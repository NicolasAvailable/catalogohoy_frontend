import { inject, Injectable } from '@angular/core';
import { isNativeApp } from '@catalogohoy/core';
import {
  EcommerceConfigStore,
  NO_CURRENCY_SYMBOL,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { jsPDF } from 'jspdf';
import {
  buildInvoiceFilename,
  isVentaFeatureEnabled,
  Order,
  OrderCustomerFields,
  orderCustomerExtras,
  OrderItem,
} from '../domain';
import { OrderService } from './order.service';

/** Texto para el comercio según el código que devuelve `send-order-action`. */
export function orderActionErrorMessage(error: Error): string {
  if (error.message === 'plan_required')
    return 'Disponible en planes pagos. Mejora tu plan para enviarles mensajes a tus clientes.';
  if (error.message === 'no_phone')
    return 'La orden no tiene un teléfono válido.';
  return 'No se pudo enviar el mensaje. Prueba de nuevo en unos minutos.';
}

const PAYMENT_LABELS: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta_credito: 'Tarjeta de crédito',
  pago_movil: 'Pago móvil',
  binance: 'Binance',
  zelle: 'Zelle',
  paypal: 'PayPal',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  completed: 'Completada',
  cancelled: 'Cancelada',
};

const BLACK = [0, 0, 0] as const;
const GREY = [120, 120, 120] as const;
const LIGHT = [200, 200, 200] as const;
/** Interlineado que da 5mm por línea a 9pt, el paso del encabezado. */
const LINE_HEIGHT = 5 / (9 * 0.352778);

/** Store/currency context for rendering a receipt outside the admin (e.g. the
 *  public catalog invoice), where the config/tenant/currency stores aren't
 *  populated. Omit to derive everything from those stores (admin path). */
export interface OrderPdfContext {
  storeName: string;
  currencySymbol: string;
  showDualBs: boolean;
  /** false = catálogo solo-Bs (precio de referencia oculto): el recibo se
   *  renderiza en bolívares en vez de la moneda de referencia. Default true. */
  showReference?: boolean;
  logoUrl: string | null;
  /** CAT-84: % de impuesto incluido en los precios (desglose informativo). */
  taxRate?: number | null;
  /** Etiqueta del impuesto (IVA/ITBIS/IGV…). */
  taxLabel?: string | null;
  /** Catálogo de Venezuela: `orders.nit` se rotula "Cédula/RIF". */
  isVenezuela?: boolean;
  /** Campos de "Datos del cliente" del catálogo: los activos salen en el PDF. */
  customerFields?: OrderCustomerFields | null;
}

@Injectable({ providedIn: 'root' })
export class OrderPdfService {
  private readonly configStore = inject(EcommerceConfigStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly orderService = inject(OrderService);

  /**
   * @param order   The order to render.
   * @param context Optional store/currency context. Pass it when the admin
   *   stores aren't available (e.g. the public catalog invoice) so the exact
   *   same receipt can be produced outside the admin. Omit it in the admin and
   *   it derives everything from the config/tenant/currency stores.
   * @param opts    `as: 'blob'` devuelve el PDF en memoria (para enviarlo por
   *   WhatsApp, CAT-80) en vez de descargarlo.
   */
  async download(
    order: Order,
    context?: OrderPdfContext,
    opts?: { as?: 'save' | 'blob' }
  ): Promise<{ blob: Blob; filename: string } | void> {
    let storeName: string;
    let showDualBs: boolean;
    let cs: string;
    let logoUrl: string | null;
    // CAT-84: desglose informativo del impuesto incluido (null = no mostrar).
    let taxRate: number | null = null;
    let taxLabel = 'IVA';
    let customerFields: OrderCustomerFields | null;

    if (context) {
      storeName = context.storeName || 'Catálogo';
      showDualBs = context.showDualBs;
      taxRate = context.taxRate && context.taxRate > 0 ? context.taxRate : null;
      taxLabel = context.taxLabel?.trim() || 'IVA';
      // `''` es un valor válido: el storefront ya mapeó el centinela "sin
      // símbolo" a cadena vacía, así que no debe caer al '$' de fallback.
      cs = context.currencySymbol ?? '$';
      logoUrl = context.logoUrl;
      customerFields = context.customerFields ?? null;
    } else {
      // Ensure the tenant currency is loaded (cache-first — typically a no-op
      // because some view has already primed it, but cheap if not).
      const tenantId = await this.tenantStore.getTenantIdAsync();
      if (tenantId) {
        await this.tenantCurrency.load(tenantId);
        // Órdenes no carga la config por su cuenta: sin esto, entrando directo
        // a /orders el PDF salía sin logo ni los datos activos del cliente.
        await this.configStore.loadConfig(String(tenantId));
      }

      const config = this.configStore.config();
      storeName = config?.name || this.tenantStore.tenantName() || 'Catálogo';
      // Show the bolivar total only for Venezuela-style dual catalogs.
      showDualBs = this.tenantCurrency.showDualCurrency();
      // Symbol: the catalog's reference (display) currency. VE renders its
      // chosen reference (USD '$' or EUR '€') with the Bs. dual shown below;
      // every other country renders its local currency.
      cs = this.tenantCurrency.displaySymbol() || config?.currencySymbol || '$';
      logoUrl = config?.logo ?? null;
      customerFields = config?.customerFields ?? null;
      taxRate = config?.taxRate && config.taxRate > 0 ? config.taxRate : null;
      taxLabel = config?.taxLabel?.trim() || 'IVA';
    }
    // El centinela zero-width "sin símbolo" se normaliza a '' — jsPDF con las
    // fuentes estándar no sabe renderizar U+200B y pintaría un glifo basura.
    if (cs === NO_CURRENCY_SYMBOL) cs = '';

    // Per-línea en Bs derivado del snapshot de la orden (rate = totalBs/totalUsd),
    // para que los montos por línea cuadren con el total guardado. Un catálogo
    // solo-Bs (showReference=false) renderiza todo el recibo en bolívares; el
    // resto mantiene la moneda de referencia.
    const rate =
      order.totalBs && order.totalUsd > 0 ? order.totalBs / order.totalUsd : 0;
    const soloBs = context?.showReference === false && rate > 0;
    // Bolívares en formato es-VE: miles con punto, decimales con coma.
    const fmtBs = (n: number): string => {
      const [ent, dec] = n.toFixed(2).split('.');
      return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
    };
    const money = (amount: number): string =>
      soloBs ? `Bs. ${fmtBs(amount * rate)}` : `${cs}${amount.toFixed(2)}`;
    // Catálogo dual (referencia + Bs): cada línea muestra además su
    // equivalente en bolívares al rate del snapshot de la orden. Solo-Bs ya
    // renderiza todo en Bs vía money(); el resto de países no muestra Bs.
    const showBsPerLine = !soloBs && showDualBs && rate > 0;
    const moneyBs = (amount: number): string => `Bs. ${fmtBs(amount * rate)}`;

    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageW = 210;
    const pageH = 297;
    const margin = 25;
    const contentW = pageW - margin * 2;
    const bottom = pageH - margin;
    let y = margin;

    // Salta a una página nueva si lo próximo a dibujar no entra en la actual
    // (órdenes largas: sin esto todo lo que pasaba de ~272mm se dibujaba
    // fuera de la hoja y el PDF salía cortado). `onNewPage` permite repetir
    // encabezados (p.ej. el de la tabla de productos) al continuar.
    const ensureSpace = (needed: number, onNewPage?: () => void): void => {
      if (y + needed <= bottom) return;
      doc.addPage();
      y = margin;
      onNewPage?.();
    };

    // ── Try to load logo ──────────────────────────────────────
    let logoData: string | null = null;
    if (logoUrl) {
      try {
        const res = await fetch(logoUrl, { mode: 'cors' });
        const blob = await res.blob();
        logoData = await this.blobToBase64(blob);
      } catch {
        /* logo failed — proceed without */
      }
    }

    // ── Header ────────────────────────────────────────────────
    // Right: Logo
    if (logoData) {
      try {
        doc.addImage(logoData, 'PNG', pageW - margin - 20, y, 20, 20);
      } catch {
        /* unsupported format */
      }
    }

    // Left: title — a completed order is a closed sale, so it renders as a
    // "Recibo de Venta / Nota de Entrega"; pending/cancelled stay as "Orden".
    // Beta cerrada: solo los tenants del allowlist ven el PDF como "Recibo de
    // Venta / Nota de Entrega"; el resto conserva el título "Orden".
    const isReceipt =
      order.status === 'completed' && isVentaFeatureEnabled(order.tenantId);
    const docNoun = isReceipt ? 'Recibo' : 'Orden';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(...BLACK);
    doc.text(isReceipt ? 'Recibo de Venta' : 'Orden', margin, y + 8);
    y += 16;

    if (isReceipt) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...GREY);
      doc.text(
        `Nota de Entrega N° ${order.orderNumber ?? order.id}`,
        margin,
        y + 4
      );
      doc.setTextColor(...BLACK);
      y += 8;
    } else {
      y += 2;
    }

    // Order metadata
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...BLACK);

    const createdDate = new Date(order.createdAt);
    const formatLong = (d: Date) =>
      d.toLocaleDateString('es-VE', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    // Receipts show the exact date AND time of the sale (needed for a
    // "nota de entrega"); orders keep the date-only creation label.
    const formatDateTime = (d: Date) =>
      d.toLocaleString('es-VE', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

    // delivery_date is "YYYY-MM-DD"; parse as local to avoid UTC shift.
    let deliveryDate: Date | null = null;
    if (order.deliveryDate) {
      const [y, m, d] = order.deliveryDate.split('-').map(Number);
      deliveryDate = new Date(y, m - 1, d);
    }

    const meta: [string, string][] = [
      [isReceipt ? 'Número de recibo' : 'Número de orden', `#${order.orderNumber ?? order.id}`],
      [
        isReceipt ? 'Fecha y hora' : 'Fecha de creación',
        isReceipt ? formatDateTime(createdDate) : formatLong(createdDate),
      ],
      [
        'Fecha de entrega',
        deliveryDate ? formatLong(deliveryDate) : formatLong(createdDate),
      ],
      ['Estado', STATUS_LABELS[order.status] ?? order.status],
    ];
    if (order.paymentMethod) {
      meta.push([
        'Método de pago',
        PAYMENT_LABELS[order.paymentMethod] ?? order.paymentMethod,
      ]);
    }

    for (const [label, value] of meta) {
      doc.setFont('helvetica', 'bold');
      doc.text(label, margin, y);
      doc.setFont('helvetica', 'normal');
      doc.text(value, margin + 40, y);
      y += 5;
    }

    y += 6;

    // ── Two-column: Store info / Customer ──────────────────────
    const colR = margin + contentW / 2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(storeName, margin, y);
    doc.text('Cliente', colR, y);
    y += 5;

    // Cada columna avanza por su cuenta; los textos largos bajan de línea en
    // vez de invadir la otra columna o salirse de la hoja.
    const colW = contentW / 2 - 5;
    let yL = y;
    let yR = y;
    const leftLine = (text: string): void => {
      const lines: string[] = doc.splitTextToSize(text, colW);
      doc.text(lines, margin, yL, { lineHeightFactor: LINE_HEIGHT });
      yL += lines.length * 5;
    };
    const rightLine = (text: string): void => {
      const lines: string[] = doc.splitTextToSize(text, colW);
      doc.text(lines, colR, yR, { lineHeightFactor: LINE_HEIGHT });
      yR += lines.length * 5;
    };
    const extras = orderCustomerExtras(order, customerFields);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...GREY);
    leftLine('catalogohoy.com');
    doc.setTextColor(...BLACK);
    // Dirección del CLIENTE bajo el nombre del negocio (pedido de Moto Fox,
    // CAT-271). Va rotulada para que no se lea como la de la tienda.
    if (extras.address) leftLine(`Dirección del cliente: ${extras.address}`);

    rightLine(order.name || '—');
    if (order.phone) rightLine(order.phone);
    // NIT (identificación tributaria) cuando la orden lo trae — dato fiscal
    // que el cliente necesita en el recibo para facturar.
    if (order.nit) {
      const isVe = context ? !!context.isVenezuela : this.tenantCurrency.isVenezuela();
      rightLine(`${isVe ? 'Cédula/RIF' : 'NIT'}: ${order.nit}`);
    }
    if (extras.email) rightLine(extras.email);
    y = Math.max(yL, yR);

    y += 8;

    // ── Amount line ───────────────────────────────────────────
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...BLACK);
    doc.text(
      `${money(order.totalUsd)} — ${docNoun} #${order.orderNumber ?? order.id}`,
      margin,
      y
    );
    y += 8;

    // Thin line
    doc.setDrawColor(...LIGHT);
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageW - margin, y);
    y += 6;

    // ── Pre-load product images ─────────────────────────────
    const imgSize = 10; // mm
    const imageMap = new Map<number, string>();

    const imagePromises = order.products.map(async (item, idx) => {
      if (!item.photo) return;
      try {
        const res = await fetch(item.photo, { mode: 'cors' });
        const blob = await res.blob();
        // Thumbnail JPEG en vez de la foto original: se dibuja a 10mm, así que
        // la resolución completa solo inflaba el PDF (facturas de 3+MB que no
        // subían por conexiones lentas — caso Bioma 2026-09-25).
        const b64 = await this.blobToThumbnailBase64(blob);
        imageMap.set(idx, b64);
      } catch {
        /* image failed — skip */
      }
    });
    await Promise.all(imagePromises);

    const hasAnyImage = imageMap.size > 0;
    const imgColW = hasAnyImage ? imgSize + 3 : 0;

    // ── Products table ────────────────────────────────────────
    const descX = margin + imgColW;
    const qtyX = margin + contentW - 60;
    const priceX = margin + contentW - 35;
    const totalX = pageW - margin;

    // Table header — función porque se repite en cada página en la que la
    // tabla continúa. Deja el estado de fuente listo para las filas (9pt negro).
    const drawTableHeader = (): void => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...GREY);
      doc.text('Descripción', descX, y);
      doc.text('Cant.', qtyX, y);
      doc.text('P. unitario', priceX, y);
      doc.text('Monto', totalX, y, { align: 'right' });
      y += 3;
      doc.setDrawColor(...LIGHT);
      doc.line(margin, y, pageW - margin, y);
      y += 4;
      doc.setTextColor(...BLACK);
      doc.setFontSize(9);
    };
    drawTableHeader();

    for (let i = 0; i < order.products.length; i++) {
      const item: OrderItem = order.products[i];
      const imgData = imageMap.get(i);
      const hasSku = !!item.sku;

      // Sub-líneas bajo el nombre, prolijas y en orden:
      //   1) atributos del producto (variante · talla · tramo) en una línea,
      //   2) cada adicional en su PROPIA línea ("+ Nombre ×N (monto)"),
      //   3) el SKU.
      // El precio unitario ya incluye los adicionales; acá solo se itemizan.
      const attrs = [
        item.variantName,
        item.size ? `Talla ${item.size}` : null,
        item.tierTitle ? `Al mayor: ${item.tierTitle}` : null,
      ].filter(Boolean) as string[];

      const addonLines = (item.addons ?? []).map((a) => {
        const q = a.quantity ?? 1;
        const label = q > 1 ? `${a.name} ×${q}` : a.name;
        const amount = a.price * q;
        return amount > 0
          ? `+ ${label} (${money(amount)})`
          : `+ ${label}`;
      });

      const rawSubLines = [
        attrs.length ? attrs.join(' · ') : null,
        ...addonLines,
        hasSku ? `SKU: ${item.sku}` : null,
      ].filter(Boolean) as string[];

      // Nombre del producto: se mide a 9pt y se PARTE en varias líneas si no
      // entra en la columna, para no truncar códigos/descripciones largos.
      // (Antes solo se dibujaba la 1ª línea y se perdía el resto — p. ej.
      // "...EXTRAER LIQUIDO 2L 12534" salía cortado en la factura.)
      const nameLines = doc.splitTextToSize(
        item.name,
        qtyX - descX - 6
      ) as string[];

      // Ajusta cada sub-línea al ancho de la columna (medido a 7pt) y las
      // aplana, para que nada se salga ni se trunque a una sola línea.
      doc.setFontSize(7);
      const subLines = rawSubLines.flatMap(
        (l) => doc.splitTextToSize(l, qtyX - descX - 6) as string[]
      );
      doc.setFontSize(9);

      // La fila reserva alto para TODAS las líneas del nombre (no solo la 1ª)
      // más las sub-líneas, para que ensureSpace pagine bien y nada quede fuera.
      const rowH = Math.max(
        (showBsPerLine ? 12 : 8) +
          (nameLines.length - 1) * 4 +
          subLines.length * 4,
        imgData ? imgSize + 2 : 0
      );
      // Si la fila no entra en lo que queda de página, sigue en una nueva
      // repitiendo el encabezado de la tabla.
      ensureSpace(rowH + 4, drawTableHeader);
      // Centra el nombre con la imagen solo si no hay sub-líneas; si las hay,
      // alinea arriba para que el bloque de texto no quede desbalanceado.
      const textY =
        y +
        (imgData && subLines.length === 0 && nameLines.length === 1
          ? imgSize / 2 + 1
          : 4);

      // Product image
      if (imgData) {
        try {
          doc.addImage(imgData, 'JPEG', margin, y, imgSize, imgSize);
        } catch {
          /* unsupported format */
        }
      }

      doc.setFont('helvetica', 'normal');

      // Product name — TODAS las líneas (ya partidas arriba), no solo la 1ª.
      let nameY = textY;
      for (const nl of nameLines) {
        doc.text(nl, descX, nameY);
        nameY += 4;
      }

      // Sub-líneas (atributos / adicionales / SKU) bajo el bloque del nombre.
      if (subLines.length) {
        doc.setFontSize(7);
        doc.setTextColor(...GREY);
        let subY = textY + (nameLines.length - 1) * 4;
        for (const line of subLines) {
          subY += 4;
          doc.text(line, descX, subY);
        }
        doc.setFontSize(9);
        doc.setTextColor(...BLACK);
      }

      doc.text(String(item.quantity), qtyX, textY);
      doc.text(money(item.price), priceX, textY);
      doc.text(money(item.total), totalX, textY, {
        align: 'right',
      });

      // Equivalente en Bs por línea (solo catálogos dual referencia + Bs).
      if (showBsPerLine) {
        doc.setFontSize(7);
        doc.setTextColor(...GREY);
        doc.text(moneyBs(item.price), priceX, textY + 4);
        doc.text(moneyBs(item.total), totalX, textY + 4, { align: 'right' });
        doc.setFontSize(9);
        doc.setTextColor(...BLACK);
      }

      y += rowH;

      // Separator between rows
      doc.setDrawColor(...LIGHT);
      doc.line(margin, y, pageW - margin, y);
      y += 4;
    }

    // ── Totals ────────────────────────────────────────────────
    // El bloque de totales no se parte: si no entra completo, página nueva.
    ensureSpace(24);
    const labelX = margin + contentW - 55;
    const valX = totalX;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);

    // Solo se itemiza si el ajuste es visible al cliente; si no, la factura
    // muestra Subtotal = Total (el ajuste ya está aplicado en el total).
    const adj =
      order.paymentAdjustment && order.paymentAdjustment.visible !== false
        ? order.paymentAdjustment
        : null;

    // Total mostrado: con ajuste itemizado, es la suma de las líneas visibles
    // (productos + envío ± ajuste), para que la factura SIEMPRE cuadre — aunque
    // exista una comisión oculta que reste del `total_usd` guardado.
    let displayTotalUsd = order.totalUsd;
    let displayTotalBs = order.totalBs;

    if (adj) {
      const productsSubtotal = order.products.reduce(
        (sum, p) => sum + (p.total || 0),
        0
      );
      const shipping =
        order.shippingFee && order.shippingFee > 0 ? order.shippingFee : 0;
      displayTotalUsd = productsSubtotal + shipping + adj.amount;
      const rate =
        order.totalBs && order.totalUsd > 0 ? order.totalBs / order.totalUsd : 0;
      if (rate) displayTotalBs = displayTotalUsd * rate;

      doc.text('Subtotal', labelX, y);
      doc.text(money(productsSubtotal), valX, y, { align: 'right' });
      y += 5;

      if (shipping > 0) {
        doc.text('Envío', labelX, y);
        doc.text(money(shipping), valX, y, { align: 'right' });
        y += 5;
      }

      doc.text(adj.label, labelX, y);
      doc.text(
        `${adj.kind === 'discount' ? '- ' : '+ '}${money(adj.magnitude)}`,
        valX,
        y,
        { align: 'right' }
      );
      y += 5;
    } else {
      doc.text('Subtotal', labelX, y);
      doc.text(money(order.totalUsd), valX, y, { align: 'right' });
      y += 5;
    }

    // IVA/impuesto incluido (CAT-84): desglose estilo factura fiscal — base
    // imponible → IVA → total. El precio YA lo incluye, NO altera el total.
    if (taxRate && taxRate > 0) {
      const taxBase = displayTotalUsd / (1 + Number(taxRate) / 100);
      doc.setTextColor(...GREY);
      doc.text('Base imponible', labelX, y);
      doc.text(money(taxBase), valX, y, { align: 'right' });
      y += 5;
      doc.text(`${taxLabel} ${taxRate}%`, labelX, y);
      doc.text(money(displayTotalUsd - taxBase), valX, y, { align: 'right' });
      doc.setTextColor(...BLACK);
      y += 5;
    }

    // El mirror "Total en Bs." solo en catálogos dual-moneda (referencia + Bs);
    // en un catálogo solo-Bs el total ya sale en bolívares vía money().
    if (!soloBs && showDualBs && displayTotalBs && displayTotalBs > 0) {
      doc.text('Total en Bs.', labelX, y);
      doc.text(`Bs. ${fmtBs(displayTotalBs)}`, valX, y, {
        align: 'right',
      });
      y += 5;
    }

    doc.setFont('helvetica', 'bold');
    doc.text('Total', labelX, y);
    doc.text(money(displayTotalUsd), valX, y, {
      align: 'right',
    });
    y += 10;

    // ── Comments ──────────────────────────────────────────────
    if (order.comments) {
      // Que el título "Notas" no quede huérfano al fondo de la página.
      ensureSpace(20);
      doc.setDrawColor(...LIGHT);
      doc.line(margin, y, pageW - margin, y);
      y += 6;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...GREY);
      doc.text(isReceipt ? 'Notas / Garantía:' : 'Notas:', margin, y);
      y += 4;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...BLACK);
      const lines = doc.splitTextToSize(order.comments, contentW) as string[];
      for (const line of lines) {
        ensureSpace(4.5);
        doc.text(line, margin, y);
        y += 4.5;
      }
      y += 6;
    }

    // ── Footer ────────────────────────────────────────────────
    // Anclado al pie de la ÚLTIMA página (con espacio garantizado).
    ensureSpace(12);
    y = Math.max(y, 260);
    doc.setDrawColor(...LIGHT);
    doc.line(margin, y, pageW - margin, y);
    y += 5;

    doc.setFontSize(7);
    doc.setTextColor(...GREY);
    doc.text(
      `Generado desde ${storeName} · catalogohoy.com`,
      margin,
      y
    );

    // Nombre del archivo: la factura se identifica por el cliente, no por el
    // número de orden (ver buildInvoiceFilename). El `seq` numera las órdenes
    // repetidas de un mismo cliente ("Juan Pérez.pdf", "Juan Pérez (2).pdf") y
    // solo aplica en el admin: la factura del catálogo público (con `context`)
    // es una sola orden recién hecha → nombre limpio.
    const seq = context
      ? undefined
      : await this.orderService.clientOrderOrdinal(order);
    const filename = buildInvoiceFilename(order, { isReceipt, seq });
    if (opts?.as === 'blob') {
      return { blob: doc.output('blob') as Blob, filename };
    }
    // App nativa (Capacitor): el WebView de Android ignora las descargas de
    // `blob:` que hace jsPDF (`doc.save` → <a download>), así que el PDF
    // "se descargaba" sin que pasara nada (caso Grado Cero, dic 2026). Ahí lo
    // subimos al CDN y lo abrimos en el navegador del sistema (Custom Tabs /
    // Safari View Controller), desde donde se ve, guarda y comparte.
    if (!context && isNativeApp()) {
      await this.openInNativeApp(order, doc.output('blob') as Blob, filename);
      return;
    }
    doc.save(filename);
  }

  /** "Enviar factura": genera el PDF, lo sube y se lo manda por WhatsApp al
   *  teléfono de la orden con la plantilla `order_invoice`. Lo usan Órdenes y
   *  el Punto de venta. El error trae el código (ver orderActionErrorMessage). */
  async sendByWhatsApp(order: Order): Promise<Error | null> {
    try {
      const rendered = await this.download(order, undefined, { as: 'blob' });
      if (!rendered) return new Error('pdf_failed');
      const tenantId = await this.tenantStore.getTenantIdAsync();
      if (!tenantId) return new Error('no_tenant');
      const uploaded = await this.orderService.uploadInvoicePdf(
        tenantId,
        order.id,
        rendered.blob,
        rendered.filename
      );
      if (uploaded.isLeft()) return uploaded.value;
      const sent = await this.orderService.sendOrderAction(
        order.id,
        'invoice',
        uploaded.value as { url: string; filename: string }
      );
      return sent.isLeft() ? sent.value : null;
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }

  /** Sube el PDF (mismo bucket que "Enviar factura") y lo abre fuera del
   *  WebView. Tira error si algo falla, para que la vista muestre "No se pudo
   *  generar el PDF" en vez de un falso "PDF descargado". */
  private async openInNativeApp(
    order: Order,
    blob: Blob,
    filename: string
  ): Promise<void> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) throw new Error('no_tenant');
    const uploaded = await this.orderService.uploadInvoicePdf(
      tenantId,
      order.id,
      blob,
      filename
    );
    if (uploaded.isLeft()) throw uploaded.value;
    const { url } = uploaded.value as { url: string };
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url, presentationStyle: 'popover' });
    } catch {
      // Sin plugin: que lo resuelva el sistema (abre el navegador externo).
      window.open(url, '_system');
    }
  }

  /** Foto → thumbnail JPEG (~256px de lado, fondo blanco porque JPEG no tiene
   *  alfa). A los 10mm a los que se dibuja en la factura sigue sobrando
   *  resolución; el peso del PDF baja de ~3MB a cientos de KB. Si el formato
   *  no se puede rasterizar, cae al original. */
  private async blobToThumbnailBase64(blob: Blob, maxSide = 256): Promise<string> {
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return this.blobToBase64(blob);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      return canvas.toDataURL('image/jpeg', 0.8);
    } catch {
      return this.blobToBase64(blob);
    }
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
}
