// Factura / recibo de una orden en PDF para el asistente de WhatsApp.
// Replica el diseño del PDF del panel (libs/catalogohoy/order/src/infrastructure/
// order-pdf.service.ts) sin las miniaturas de producto (Deno no tiene canvas
// para reducirlas). Pedido desde #soporte 2026-12-01: "la factura de la orden,
// pero reflejada toda en bolívares".
import { jsPDF } from "npm:jspdf@3.0.3";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export interface InvoiceItem {
  name: string; quantity: number; price: number; total: number;
  sku?: string | null; size?: string | null; variantName?: string | null; tierTitle?: string | null;
  addons?: { name: string; price: number; quantity?: number }[] | null;
}
export interface InvoiceOrder {
  id: number; order_number: number | null; name: string | null; phone: string | null; nit?: string | null;
  status: string; created_at: string; delivery_date?: string | null; payment_method: string | null;
  products: InvoiceItem[] | null; total_usd: number | null; total_bs: number | null;
  shipping_fee: number | null; comments: string | null;
  payment_adjustment?: { label: string; kind: "discount" | "surcharge"; amount: number; magnitude: number; visible?: boolean } | null;
}
export interface InvoiceStore {
  name: string; logoUrl: string | null; symbol: string; isVenezuela: boolean;
  taxRate: number | null; taxLabel: string;
}
/** reference = moneda del catálogo (+ Bs si la tienda es dual) · bs = todo en bolívares. */
export type InvoiceCurrency = "reference" | "bs";

export const INVOICE_ORDER_FIELDS =
  "id, order_number, name, phone, nit, status, created_at, delivery_date, payment_method, products, total_usd, total_bs, shipping_fee, comments, payment_adjustment";

const PAYMENT_LABELS: Record<string, string> = {
  efectivo: "Efectivo", transferencia: "Transferencia", tarjeta_credito: "Tarjeta de crédito",
  pago_movil: "Pago móvil", binance: "Binance", zelle: "Zelle", paypal: "PayPal",
};
const STATUS_LABELS: Record<string, string> = { pending: "Pendiente", completed: "Completada", cancelled: "Cancelada", credit: "A crédito" };
const NO_SYMBOL = "​";
const GREY = [120, 120, 120] as const;
const LIGHT = [200, 200, 200] as const;

/** Bolívares en formato es-VE: miles con punto, decimales con coma. */
export function fmtBs(n: number): string {
  const [ent, dec] = Math.abs(n).toFixed(2).split(".");
  return (n < 0 ? "-" : "") + ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + dec;
}

/** Tasa de la factura: la congelada en la orden (total_bs / total_usd) o, si no hay, la actual. */
export function orderRate(order: Pick<InvoiceOrder, "total_bs" | "total_usd">): number {
  const usd = Number(order.total_usd) || 0;
  const bs = Number(order.total_bs) || 0;
  return usd > 0 && bs > 0 ? bs / usd : 0;
}

export function invoiceFilename(order: Pick<InvoiceOrder, "name" | "order_number" | "id" | "status">, currency: InvoiceCurrency): string {
  const ref = order.order_number ?? order.id;
  const name = (order.name ?? "").normalize("NFC").replace(/[\\/:*?"<>|#\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const base = name ? `${name} - Orden ${ref}` : `${order.status === "completed" ? "recibo" : "orden"}-${ref}`;
  return base + (currency === "bs" ? " (Bs)" : "") + ".pdf";
}

export async function loadInvoiceStore(db: SupabaseClient, tenantId: number, shopName: string): Promise<InvoiceStore> {
  const [{ data: cfg }, { data: t }] = await Promise.all([
    db.from("tenant_ecommerce_config").select("logo, currency_symbol, tax_rate, tax_label").eq("tenant_id", tenantId).maybeSingle(),
    db.from("tenants").select("country_code").eq("id", tenantId).maybeSingle(),
  ]);
  const symbol = cfg?.currency_symbol === NO_SYMBOL ? "" : (cfg?.currency_symbol ?? "$");
  const tax = Number(cfg?.tax_rate);
  return {
    name: shopName || "Catálogo", logoUrl: cfg?.logo ?? null, symbol,
    isVenezuela: t?.country_code === "VE", taxRate: tax > 0 ? tax : null, taxLabel: cfg?.tax_label?.trim() || "IVA",
  };
}

async function fetchLogo(url: string | null): Promise<{ data: Uint8Array; format: "PNG" | "JPEG" } | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.length > 2_000_000) return null;
    if (data[0] === 0x89 && data[1] === 0x50) return { data, format: "PNG" };
    if (data[0] === 0xff && data[1] === 0xd8) return { data, format: "JPEG" };
  } catch { /* sin logo */ }
  return null; // webp/svg: jsPDF no los dibuja → se omite el logo
}

/**
 * @param rate Bs por unidad de referencia. 0 = la tienda no usa bolívares.
 * @param showDualBs muestra el equivalente en Bs debajo (catálogos dual).
 */
export async function renderInvoice(
  order: InvoiceOrder, store: InvoiceStore, currency: InvoiceCurrency, rate: number, showDualBs: boolean,
): Promise<{ blob: Blob; filename: string }> {
  if (currency === "bs" && !(rate > 0)) throw Error("La tienda no tiene una tasa en bolívares configurada.");
  const soloBs = currency === "bs";
  const cs = store.symbol;
  const money = (n: number) => soloBs ? `Bs. ${fmtBs(n * rate)}` : `${n < 0 ? "-" : ""}${cs}${Math.abs(n).toFixed(2)}`;
  const moneyBs = (n: number) => `Bs. ${fmtBs(n * rate)}`;
  const showBsPerLine = !soloBs && showDualBs && rate > 0;
  const items = order.products ?? [];
  const totalUsd = Number(order.total_usd) || 0;
  const ref = order.order_number ?? order.id;
  const isReceipt = order.status === "completed";

  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const pageW = 210, margin = 25, contentW = pageW - margin * 2, bottom = 297 - margin;
  let y = margin;
  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (y + needed <= bottom) return;
    doc.addPage();
    y = margin;
    onNewPage?.();
  };

  const logo = await fetchLogo(store.logoUrl);
  if (logo) {
    try { doc.addImage(logo.data, logo.format, pageW - margin - 20, y, 20, 20); } catch { /* formato no soportado */ }
  }

  doc.setFont("helvetica", "bold").setFontSize(28).setTextColor(0, 0, 0);
  doc.text(isReceipt ? "Recibo de Venta" : "Orden", margin, y + 8);
  y += 16;
  if (isReceipt) {
    doc.setFont("helvetica", "normal").setFontSize(11).setTextColor(...GREY);
    doc.text(`Nota de Entrega N° ${ref}`, margin, y + 4);
    doc.setTextColor(0, 0, 0);
    y += 12;
  } else y += 2;

  const tz = { timeZone: "America/Caracas" } as const;
  const created = new Date(order.created_at);
  const long = (d: Date) => d.toLocaleDateString("es-VE", { ...tz, year: "numeric", month: "long", day: "numeric" });
  const dateTime = (d: Date) => d.toLocaleString("es-VE", { ...tz, year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const delivery = order.delivery_date ? new Date(order.delivery_date + "T12:00:00-04:00") : null;
  const meta: [string, string][] = [
    [isReceipt ? "Número de recibo" : "Número de orden", `#${ref}`],
    [isReceipt ? "Fecha y hora" : "Fecha de creación", isReceipt ? dateTime(created) : long(created)],
    ["Fecha de entrega", long(delivery ?? created)],
    ["Estado", STATUS_LABELS[order.status] ?? order.status],
  ];
  if (order.payment_method) meta.push(["Método de pago", PAYMENT_LABELS[order.payment_method] ?? order.payment_method]);
  if (soloBs) meta.push(["Tasa", `Bs. ${fmtBs(rate)} por ${cs || "unidad"}`]);
  doc.setFontSize(9);
  for (const [label, value] of meta) {
    doc.setFont("helvetica", "bold").text(label, margin, y);
    doc.setFont("helvetica", "normal").text(value, margin + 40, y);
    y += 5;
  }
  y += 6;

  const colR = margin + contentW / 2;
  doc.setFont("helvetica", "bold").text(store.name, margin, y);
  doc.text("Cliente", colR, y);
  y += 5;
  doc.setFont("helvetica", "normal").setTextColor(...GREY).text("catalogohoy.com", margin, y);
  doc.setTextColor(0, 0, 0).text(order.name || "—", colR, y);
  y += 5;
  if (order.phone) { doc.text(order.phone, colR, y); y += 5; }
  if (order.nit) { doc.text(`${store.isVenezuela ? "Cédula/RIF" : "NIT"}: ${order.nit}`, colR, y); y += 5; }
  y += 8;

  doc.setFont("helvetica", "bold").setFontSize(14).text(`${money(totalUsd)} — ${isReceipt ? "Recibo" : "Orden"} #${ref}`, margin, y);
  y += 8;
  doc.setDrawColor(...LIGHT).setLineWidth(0.3).line(margin, y, pageW - margin, y);
  y += 6;

  // Columnas de montos alineadas a la derecha: en Bs los importes son largos (Bs. 1.234.567,89).
  const descX = margin, qtyX = margin + contentW - 82, priceX = pageW - margin - 38, totalX = pageW - margin;
  const header = () => {
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GREY);
    doc.text("Descripción", descX, y);
    doc.text("Cant.", qtyX, y);
    doc.text("P. unitario", priceX, y, { align: "right" });
    doc.text("Monto", totalX, y, { align: "right" });
    y += 3;
    doc.setDrawColor(...LIGHT).line(margin, y, pageW - margin, y);
    y += 4;
    doc.setTextColor(0, 0, 0).setFontSize(9);
  };
  header();

  for (const item of items) {
    const attrs = [item.variantName, item.size ? `Talla ${item.size}` : null, item.tierTitle ? `Al mayor: ${item.tierTitle}` : null].filter(Boolean);
    const addons = (item.addons ?? []).map((a) => {
      const q = a.quantity ?? 1;
      const amount = a.price * q;
      return `+ ${q > 1 ? `${a.name} ×${q}` : a.name}${amount > 0 ? ` (${money(amount)})` : ""}`;
    });
    const raw = [attrs.length ? attrs.join(" · ") : null, ...addons, item.sku ? `SKU: ${item.sku}` : null].filter(Boolean) as string[];
    const width = qtyX - descX - 6;
    const nameLines = doc.splitTextToSize(item.name ?? "", width) as string[];
    doc.setFontSize(7);
    const sub = raw.flatMap((l) => doc.splitTextToSize(l, width) as string[]);
    doc.setFontSize(9);
    const rowH = (showBsPerLine ? 12 : 8) + (nameLines.length - 1) * 4 + sub.length * 4;
    ensureSpace(rowH + 4, header);
    const textY = y + 4;
    doc.setFont("helvetica", "normal");
    nameLines.forEach((l, i) => doc.text(l, descX, textY + i * 4));
    if (sub.length) {
      doc.setFontSize(7).setTextColor(...GREY);
      sub.forEach((l, i) => doc.text(l, descX, textY + (nameLines.length - 1) * 4 + (i + 1) * 4));
      doc.setFontSize(9).setTextColor(0, 0, 0);
    }
    doc.text(String(item.quantity), qtyX, textY);
    doc.text(money(Number(item.price) || 0), priceX, textY, { align: "right" });
    doc.text(money(Number(item.total) || 0), totalX, textY, { align: "right" });
    if (showBsPerLine) {
      doc.setFontSize(7).setTextColor(...GREY);
      doc.text(moneyBs(Number(item.price) || 0), priceX, textY + 4, { align: "right" });
      doc.text(moneyBs(Number(item.total) || 0), totalX, textY + 4, { align: "right" });
      doc.setFontSize(9).setTextColor(0, 0, 0);
    }
    y += rowH;
    doc.setDrawColor(...LIGHT).line(margin, y, pageW - margin, y);
    y += 4;
  }

  // Totales: mismas reglas que el panel (ajuste visible itemizado, IVA incluido informativo).
  ensureSpace(30);
  const labelX = margin + contentW - 60;
  const row = (label: string, value: string) => {
    doc.text(label, labelX, y);
    doc.text(value, totalX, y, { align: "right" });
    y += 5;
  };
  doc.setFont("helvetica", "normal").setFontSize(9);
  const adj = order.payment_adjustment && order.payment_adjustment.visible !== false ? order.payment_adjustment : null;
  let displayTotal = totalUsd;
  const shipping = Number(order.shipping_fee) > 0 ? Number(order.shipping_fee) : 0;
  if (adj) {
    const subtotal = items.reduce((s, p) => s + (Number(p.total) || 0), 0);
    displayTotal = subtotal + shipping + adj.amount;
    row("Subtotal", money(subtotal));
    if (shipping) row("Envío", money(shipping));
    row(adj.label, `${adj.kind === "discount" ? "- " : "+ "}${money(adj.magnitude)}`);
  } else {
    row("Subtotal", money(totalUsd - shipping));
    if (shipping) row("Envío", money(shipping));
  }
  if (store.taxRate) {
    const base = displayTotal / (1 + store.taxRate / 100);
    doc.setTextColor(...GREY);
    row("Base imponible", money(base));
    row(`${store.taxLabel} ${store.taxRate}%`, money(displayTotal - base));
    doc.setTextColor(0, 0, 0);
  }
  if (showBsPerLine) row("Total en Bs.", moneyBs(displayTotal));
  doc.setFont("helvetica", "bold");
  row("Total", money(displayTotal));
  y += 5;

  if (order.comments) {
    ensureSpace(20);
    doc.setDrawColor(...LIGHT).line(margin, y, pageW - margin, y);
    y += 6;
    doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...GREY).text(isReceipt ? "Notas / Garantía:" : "Notas:", margin, y);
    y += 4;
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(0, 0, 0);
    for (const line of doc.splitTextToSize(order.comments, contentW) as string[]) {
      ensureSpace(4.5);
      doc.text(line, margin, y);
      y += 4.5;
    }
    y += 6;
  }

  ensureSpace(12);
  y = Math.max(y, 260);
  doc.setDrawColor(...LIGHT).line(margin, y, pageW - margin, y);
  y += 5;
  doc.setFontSize(7).setTextColor(...GREY).text(`Generado desde ${store.name} · catalogohoy.com`, margin, y);

  return { blob: new Blob([doc.output("arraybuffer")], { type: "application/pdf" }), filename: invoiceFilename(order, currency) };
}
