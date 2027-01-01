// Catálogo en PDF con fotos para el asistente de WhatsApp: el mismo contenido que ve el
// cliente en la web (productos visibles, categorías, precio y oferta), listo para compartir.
// El reporte de inventario (reports.ts) es otra cosa: columnas de texto para el dueño.
import { jsPDF } from "npm:jspdf@3.0.3";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fmtBs } from "./invoice.ts";
import type { Thumb } from "./thumbs.ts";

/** Productos por archivo: más que esto se manda en partes (offset). Ver el límite de llamadas en thumbs.ts. */
export const CATALOG_PDF_MAX = 100;
const NO_SYMBOL = "​";

interface Variant { name: string; price: number; originalPrice?: number; stock?: number | null; sizes?: Size[]; isHidden?: boolean }
interface Size { name: string; stock?: number | string | null }
export interface CatalogProduct {
  id: number; name: string; description: string | null; price: number | null; price_promotional: number | null;
  stock: number | null; is_sold_out: boolean; photos: string[] | null;
  is_sized: boolean; sizes: Size[] | null; is_variant: boolean; variants: Variant[] | null; sell_base: boolean | null;
  is_wholesale: boolean; wholesale_tiers: { title: string; price: number }[] | null;
  product_categories: { category_id: number; category_position: number | null }[];
}
export interface CatalogStore {
  name: string; url: string; logo: string | null; symbol: string; accent: [number, number, number];
  decimal: string; thousand: string; showPrices: boolean; showReference: boolean; hideSoldOut: boolean;
  /** El diseño ordena las categorías de la A a la Z. */
  categoriesAz: boolean;
  /** Bs por unidad; 0 = no se muestra el equivalente. */
  bsRate: number; maxProducts: number | null;
}
export interface CatalogSection { title: string | null; products: CatalogProduct[] }

export const CATALOG_PRODUCT_FIELDS =
  "id, name, description, price, price_promotional, stock, is_sold_out, photos, is_sized, sizes, is_variant, variants, sell_base, " +
  "is_wholesale, wholesale_tiers, product_categories(category_id, category_position)";

const isVideo = (url: string) => /\.(mp4|webm|ogg|ogv|mov)(?:\?|$|#)/i.test(url);
export const coverPhoto = (p: CatalogProduct): string | null => (p.photos ?? []).find((u) => u && !isVideo(u)) ?? null;

// ── Reglas del catálogo público (product-card.ts / product-stock.ts) ────────
const sumStock = (items: { stock?: number | string | null }[]): number | null =>
  items.some((s) => s.stock == null || s.stock === "") ? null : items.reduce((n, s) => n + Number(s.stock), 0);
const variantStock = (v: Variant) => sumStock(v.sizes?.length ? v.sizes : [v]);
const shownVariants = (p: CatalogProduct) => p.is_variant ? (p.variants ?? []).filter((v) => !v.isHidden) : [];

export function isSoldOut(p: CatalogProduct): boolean {
  if (p.is_sold_out) return true;
  const variants = shownVariants(p);
  if (variants.length && p.sell_base === false) {
    const stocks = variants.map(variantStock);
    return !stocks.includes(null) && stocks.every((s) => Number(s) <= 0);
  }
  const total = p.is_sized && p.sizes?.length ? sumStock(p.sizes) : p.stock;
  return total !== null && Number(total) <= 0;
}

export interface CardPrice { from: boolean; price: number; before: number | null }
export function cardPrice(p: CatalogProduct): CardPrice | null {
  const promo = Number(p.price_promotional) || 0, base = Number(p.price) || 0;
  const variants = shownVariants(p);
  if (variants.length && (p.sell_base === false || !(promo || base))) {
    const inStock = variants.filter((v) => (variantStock(v) ?? Infinity) > 0);
    const prices = (inStock.length ? inStock : variants).map((v) => Number(v.price)).filter((n) => n > 0);
    if (!prices.length) return null;
    return { from: new Set(prices).size > 1, price: Math.min(...prices), before: null };
  }
  if (promo > 0) return { from: false, price: promo, before: base > promo ? base : null };
  return base > 0 ? { from: false, price: base, before: null } : null;
}

export function formatPrice(n: number, decimal: string, thousand: string): string {
  const [int, frac] = Number.isInteger(n) ? [String(n)] : n.toFixed(2).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, thousand);
  return frac ? grouped + decimal + frac : grouped;
}

/** Las fuentes estándar del PDF solo cubren Latin-1 y algunos signos: quita emojis y lo demás. */
export function pdfText(text: string): string {
  return text.normalize("NFC").replace(/[^\u0020-\u007e\u00a1-\u00ff€–—‘’“”•…™]/g, " ").replace(/\s+/g, " ").trim();
}

function hexColor(hex: unknown): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex ?? ""));
  const rgb = m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : [23, 23, 23];
  // Un color muy claro no se lee sobre el papel blanco.
  const light = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 170;
  return (light ? [23, 23, 23] : rgb) as [number, number, number];
}

export async function loadCatalogStore(
  db: SupabaseClient, tenantId: number, name: string, url: string, dualRate: number,
): Promise<CatalogStore> {
  const [{ data: cfg }, { data: cc }, { data: t }] = await Promise.all([
    db.from("tenant_ecommerce_config").select(
      "logo, theme_color, currency, currency_symbol, design, customer_fields, show_reference_price, show_local_currency_price",
    ).eq("tenant_id", tenantId).maybeSingle(),
    db.from("tenant_currency_config").select("currency_symbol, display_currency, decimal_separator, thousand_separator")
      .eq("tenant_id", tenantId).maybeSingle(),
    db.from("tenants").select("country_code, plan_id").eq("id", tenantId).maybeSingle(),
  ]);
  // Mismo criterio que el catálogo web (ecommerce.service.ts): en Venezuela manda la config
  // de la tienda (la otra suele ser "Bs."); en el resto, la moneda de "Tasas del día".
  const isVenezuela = t?.country_code === "VE";
  const hidden = cc?.currency_symbol === NO_SYMBOL || cfg?.currency_symbol === NO_SYMBOL;
  const symbol = hidden ? "" : (isVenezuela ? cfg?.currency_symbol : cc?.currency_symbol?.trim() || cfg?.currency_symbol?.trim()) || "$";
  const printable = pdfText(symbol);
  // Plan gratis: el catálogo público solo muestra los primeros N productos.
  const { data: plan } = t?.plan_id
    ? await db.from("plans").select("is_free, max_products").eq("id", t.plan_id).maybeSingle() : { data: null };
  return {
    name, url, logo: cfg?.logo ?? null, accent: hexColor(cfg?.theme_color),
    symbol: symbol && printable !== symbol.trim() ? `${cc?.display_currency ?? cfg?.currency ?? ""} ` : printable,
    decimal: cc?.decimal_separator || ",", thousand: cc?.thousand_separator || ".",
    showPrices: cfg?.design?.look?.showPrice !== false, showReference: cfg?.show_reference_price !== false,
    categoriesAz: cfg?.design?.look?.categoryOrder === "az",
    hideSoldOut: cfg?.customer_fields?.hideSoldOut === true,
    bsRate: isVenezuela && cfg?.show_local_currency_price !== false ? dualRate : 0,
    maxProducts: plan?.is_free ? Number(plan.max_products) || null : null,
  };
}

/** Agrupa por categoría en el orden del catálogo. Cada producto sale una sola vez, en su primera categoría. */
export function groupByCategory(products: CatalogProduct[], categories: { id: number; name: string }[]): CatalogSection[] {
  const pending = new Set(products);
  const sections: CatalogSection[] = [];
  for (const c of categories) {
    const position = (p: CatalogProduct) => p.product_categories.find((pc) => pc.category_id === c.id)?.category_position ?? Infinity;
    const own = [...pending].filter((p) => p.product_categories.some((pc) => pc.category_id === c.id));
    if (!own.length) continue;
    own.sort((a, b) => { const x = position(a), y = position(b); return x === y ? 0 : x - y; });
    own.forEach((p) => pending.delete(p));
    sections.push({ title: c.name, products: own });
  }
  if (pending.size) sections.push({ title: sections.length ? "Otros productos" : null, products: [...pending] });
  return sections;
}

const PAGE_W = 210, PAGE_H = 297, MARGIN = 14, BOTTOM = PAGE_H - 16;
const COLS = 3, GAP = 5, CARD_W = (PAGE_W - MARGIN * 2 - GAP * (COLS - 1)) / COLS;
const PHOTO_H = 47, CARD_H = 77, ROW_H = CARD_H + 4;
const GREY = [110, 110, 110] as const, LIGHT = [225, 225, 228] as const;

export interface CatalogPdfOptions { showPrices: boolean; subtitle: string; date: string }

/** @param plain convierte la descripción HTML del panel en texto. */
export function renderCatalogPdf(
  store: CatalogStore, sections: CatalogSection[], thumbs: Map<string, Thumb>, plain: (html: string) => string, opts: CatalogPdfOptions,
): Blob {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const money = (n: number) => store.symbol + formatPrice(n, store.decimal, store.thousand);
  const lines = (text: string, width: number, max: number): string[] => {
    const all = doc.splitTextToSize(pdfText(text), width) as string[];
    if (all.length <= max) return all.filter(Boolean);
    return [...all.slice(0, max - 1), all[max - 1].slice(0, -1).trimEnd() + "…"];
  };
  /** Dibuja la foto completa y centrada dentro del recuadro. */
  const photo = (t: Thumb, x: number, y: number, w: number, h: number) => {
    const k = Math.min(w / t.width, h / t.height);
    doc.addImage(t.jpeg, "JPEG", x + (w - t.width * k) / 2, y + (h - t.height * k) / 2, t.width * k, t.height * k);
  };

  // Encabezado
  let y = MARGIN;
  const logo = store.logo ? thumbs.get(store.logo) : undefined;
  if (logo) photo(logo, MARGIN, y, 22, 22);
  const headX = logo ? MARGIN + 28 : MARGIN;
  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(...store.accent);
  doc.text(lines(store.name, PAGE_W - MARGIN - headX, 1), headX, y + 8);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...GREY);
  doc.text(pdfText(opts.subtitle), headX, y + 14.5);
  if (store.url) doc.textWithLink(store.url.replace(/^https?:\/\//, ""), headX, y + 20, { url: store.url });
  y += 25;
  doc.setDrawColor(...store.accent).setLineWidth(0.6).line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 7;

  const newPage = () => { doc.addPage(); y = MARGIN; };
  const heading = (title: string) => {
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...store.accent);
    doc.text(lines(title, PAGE_W - MARGIN * 2, 1), MARGIN, y + 4);
    y += 8;
  };

  const card = (p: CatalogProduct, x: number, top: number) => {
    doc.setDrawColor(...LIGHT).setLineWidth(0.25).roundedRect(x, top, CARD_W, CARD_H, 2, 2, "S");
    const cover = coverPhoto(p);
    const thumb = cover ? thumbs.get(cover) : undefined;
    if (thumb) photo(thumb, x + 1.5, top + 1.5, CARD_W - 3, PHOTO_H - 1.5);
    else {
      doc.setFillColor(245, 245, 247).rect(x + 1.5, top + 1.5, CARD_W - 3, PHOTO_H - 1.5, "F");
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(160, 160, 160);
      doc.text("Sin foto", x + CARD_W / 2, top + PHOTO_H / 2 + 1, { align: "center" });
    }
    if (isSoldOut(p)) {
      doc.setFillColor(60, 60, 60).roundedRect(x + 3, top + 3, 15, 5, 1, 1, "F");
      doc.setFont("helvetica", "bold").setFontSize(7).setTextColor(255, 255, 255).text("Agotado", x + 10.5, top + 6.4, { align: "center" });
    }
    const tx = x + 3, tw = CARD_W - 6;
    let ty = top + PHOTO_H + 4.5;
    doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(25, 25, 25);
    for (const l of lines(p.name, tw, 3)) { doc.text(l, tx, ty); ty += 3.6; }

    if (opts.showPrices) {
      ty += 1.2;
      const tiers = p.is_wholesale ? (p.wholesale_tiers ?? []).slice(0, 3) : [];
      const price = cardPrice(p);
      if (tiers.length) {
        doc.setFontSize(7.5).setTextColor(...store.accent);
        for (const t of tiers) { doc.text(lines(`${t.title}: ${money(Number(t.price) || 0)}`, tw, 1), tx, ty); ty += 3.4; }
      } else if (price) {
        if (store.showReference) {
          const label = (price.from ? "Desde " : "") + money(price.price);
          doc.setFontSize(11).setTextColor(...store.accent).text(label, tx, ty + 0.6);
          if (price.before) {
            const bx = tx + doc.getTextWidth(label) + 2;
            doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GREY).text(money(price.before), bx, ty + 0.6);
            doc.setDrawColor(...GREY).setLineWidth(0.2).line(bx, ty - 0.4, bx + doc.getTextWidth(money(price.before)), ty - 0.4);
          }
          ty += 4.4;
        }
        if (store.bsRate > 0) {
          doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GREY);
          doc.text(`Bs. ${fmtBs(price.price * store.bsRate)}`, tx, ty);
          ty += 3.6;
        }
      }
    }

    // Lo que quepa: tallas o variantes disponibles y la descripción.
    doc.setFont("helvetica", "normal").setFontSize(7).setTextColor(...GREY);
    const available = (s: Size) => s.stock == null || Number(s.stock) > 0;
    const variants = shownVariants(p).map((v) => v.name);
    const sizes = p.is_sized ? (p.sizes ?? []).filter(available).map((s) => s.name) : [];
    const options = variants.length ? `Opciones: ${variants.join(", ")}` : sizes.length ? `Tallas: ${sizes.join(", ")}` : "";
    const room = () => Math.floor((top + CARD_H - 1.5 - ty) / 3) + 1;
    if (options && room() > 0) for (const l of lines(options, tw, Math.min(2, room()))) { doc.text(l, tx, ty); ty += 3; }
    const description = plain(p.description ?? "");
    if (description && room() > 0) for (const l of lines(description, tw, Math.min(4, room()))) { doc.text(l, tx, ty); ty += 3; }

    if (store.url) doc.link(x, top, CARD_W, CARD_H, { url: `${store.url}/product/${p.id}` });
  };

  for (const section of sections) {
    if (section.title) {
      if (y + 8 + CARD_H > BOTTOM) newPage();
      heading(section.title);
    }
    section.products.forEach((p, i) => {
      const col = i % COLS;
      if (col === 0 && y + CARD_H > BOTTOM) {
        newPage();
        if (section.title) heading(section.title);
      }
      card(p, MARGIN + col * (CARD_W + GAP), y);
      if (col === COLS - 1 || i === section.products.length - 1) y += ROW_H;
    });
    y += 3;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...GREY);
    doc.text(lines(`${store.name} · ${opts.date}`, 130, 1), MARGIN, PAGE_H - 8);
    doc.text(`${i} / ${pages}`, PAGE_W - MARGIN, PAGE_H - 8, { align: "right" });
  }
  return new Blob([doc.output("arraybuffer")], { type: "application/pdf" });
}
