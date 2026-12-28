import { jsPDF } from "npm:jspdf@3.0.3";
import * as XLSX from "npm:xlsx@0.18.5";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type Cell = string | number;
interface Table { name: string; headers: string[]; rows: Cell[][] }
export interface Report { title: string; description: string; tables: Table[] }

const DAY = 86400000;
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function midnight(date: unknown) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Usa fechas AAAA-MM-DD.");
  const time = Date.parse(date + "T04:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) throw Error("Fecha inválida.");
  return time;
}

interface Size { name: string; stock?: number | null; sku?: string }
interface Variant extends Size { price: number; sizes?: Size[] }
interface InventoryProduct {
  id: number; name: string; price: number; stock: number | null; is_sized: boolean;
  sku: string | null; description: string | null; price_promotional: number | null;
  is_hidden: boolean; is_sold_out: boolean; sizes: Size[] | null;
  is_variant: boolean; variants: Variant[] | null; addons: { name: string; price: number }[] | null;
  product_categories: { categories: { name: string } | null }[];
}
const fieldLabels = {
  name: "Producto", price: "Precio del catálogo", stock: "Existencias", sku: "SKU",
  variants: "Variantes", addons: "Adicionales", sizes: "Tallas", categories: "Categorías",
  promotional_price: "Precio promocional", description: "Descripción", hidden: "Oculto",
  sold_out: "Agotado", id: "ID del producto",
};
type Field = keyof typeof fieldLabels;
export const inventoryFields = Object.keys(fieldLabels) as Field[];
const defaults: Field[] = ["name", "price", "stock"];

function selectFields(input: unknown): Field[] {
  if (input === undefined) return defaults;
  if (!Array.isArray(input) || !input.length || !input.every(k => inventoryFields.includes(k))) {
    throw Error("Indica columnas de inventario disponibles: " + inventoryFields.join(", "));
  }
  return [...new Set<Field>(input)];
}

function sizeDetail(size: Size) {
  return size.name + " (stock: " + (size.stock ?? "sin límite") + (size.sku ? ", SKU: " + size.sku : "") + ")";
}

function inventoryCells(p: InventoryProduct, fields: Field[]) {
  const variants = p.is_variant ? p.variants ?? [] : [];
  const sizes = p.is_sized ? p.sizes ?? [] : [];
  const stocks = variants.length ? variants.flatMap(v => v.sizes?.length ? v.sizes.map(s => s.stock) : [v.stock])
    : sizes.length ? sizes.map(s => s.stock) : [p.stock];
  const values: Record<Field, Cell> = {
    id: p.id, name: p.name, price: p.price ?? "", sku: p.sku ?? "",
    stock: stocks.some(v => v == null) ? "Sin especificar" : stocks.reduce<number>((sum, v) => sum + Number(v), 0),
    sizes: [...sizes.map(sizeDetail), ...variants.flatMap(v => (v.sizes ?? []).map(s => v.name + " / " + sizeDetail(s)))].join("\n"),
    variants: variants.map(v => v.name + " · precio: " + v.price + (v.sku ? " · SKU: " + v.sku : "")
      + (v.sizes?.length ? " · " + v.sizes.map(sizeDetail).join(", ") : " · stock: " + (v.stock ?? "sin límite"))).join("\n"),
    addons: (p.addons ?? []).map(a => a.name + " (+" + a.price + ")").join("\n"),
    categories: (p.product_categories ?? []).map(c => c.categories?.name).filter(Boolean).join(", "),
    promotional_price: p.price_promotional ?? "", description: (p.description ?? "").replace(/<[^>]+>/g, " ").trim(),
    hidden: p.is_hidden ? "Sí" : "No", sold_out: p.is_sold_out ? "Sí" : "No",
  };
  return fields.map(k => values[k]);
}

export async function buildReport(db: SupabaseClient, tenant: number, kind: unknown, from: unknown, to: unknown, requestedFields?: unknown): Promise<Report> {
  const inventory = kind === "inventory";
  if (!inventory && requestedFields !== undefined) throw Error("Las columnas personalizadas corresponden al inventario.");
  const fields = selectFields(requestedFields);
  const items: Cell[][] = [];
  const days = new Map<string, { count: number; cents: number }>();
  const products = new Map<string, { name: string; qty: number }>();
  let start = 0, end = 0;
  if (!inventory) {
    if (kind !== "sales") throw Error("Reporte desconocido.");
    start = midnight(from);
    end = midnight(to) + DAY;
    if (end <= start || end - start > 366 * DAY) throw Error("Elige un período entre 1 y 366 días.");
    for (let t = start; t < end; t += DAY) days.set(new Date(t).toISOString().slice(0, 10), { count: 0, cents: 0 });
  }

  let cursor = 0;
  let processed = 0;
  while (true) {
    const query = inventory
      ? db.from("products").select("id,name,price,stock,is_sized,sizes,sku,is_variant,variants,addons,description,price_promotional,is_hidden,is_sold_out,product_categories(categories(name))")
      : db.from("orders").select("id,created_at,total_usd,products").eq("status", "completed")
        .gte("created_at", new Date(start).toISOString()).lt("created_at", new Date(end).toISOString());
    const { data, error } = await query.eq("tenant_id", tenant).gt("id", cursor).order("id").limit(250);
    if (error) throw Error("No pude consultar los datos de la tienda.");
    if (!data?.length) break;
    processed += data.length;
    if (processed > 5000) throw Error("El reporte supera las 5000 filas de origen. Reduce el alcance.");
    for (const row of data) {
      if ("name" in row) {
        items.push(inventoryCells(row as unknown as InventoryProduct, fields));
      } else {
        const day = days.get(new Date(Date.parse(row.created_at) - 4 * 3600000).toISOString().slice(0, 10))!;
        day.count++;
        day.cents += Math.round(Number(row.total_usd ?? 0) * 100);
        for (const item of row.products ?? []) {
          const key = String(item.productId ?? item.name);
          const product = products.get(key) ?? { name: item.name ?? "Sin nombre", qty: 0 };
          product.qty += Number(item.quantity) || 0;
          products.set(key, product);
        }
      }
    }
    cursor = data[data.length - 1].id;
  }
  if (inventory) return { title: "Inventario", description: "Inventario actual del catálogo", tables: [
    { name: "Productos", headers: fields.map(f => fieldLabels[f]), rows: items },
  ] };
  return { title: "Ventas", description: from + " al " + to + " · Órdenes completadas · Hora de Caracas", tables: [
    { name: "Ventas diarias", headers: ["Fecha", "Órdenes", "Ventas (USD)"], rows: Array.from(days, ([date, d]) => [date, d.count, d.cents / 100]) },
    { name: "Más vendidos", headers: ["Producto", "Unidades"], rows: [...products.values()].sort((a,b) => b.qty - a.qty).slice(0, 10).map(p => [p.name, p.qty]) },
  ] };
}

export function renderReport(report: Report, format: "pdf" | "xlsx"): Blob {
  if (format === "xlsx") {
    const book = XLSX.utils.book_new();
    for (const table of report.tables) {
      const sheet = XLSX.utils.aoa_to_sheet([[report.title], [report.description], [], table.headers, ...table.rows]);
      sheet["!cols"] = table.headers.map((_, i) => ({ wch: i === 0 ? 48 : 22 }));
      XLSX.utils.book_append_sheet(book, sheet, table.name);
    }
    return new Blob([XLSX.write(book, { type: "array", bookType: "xlsx" })], { type: XLSX_MIME });
  }
  const columnCount = Math.max(...report.tables.map(t => t.headers.length));
  const pageWidth = Math.max(210, columnCount * 45 + 30);
  const pdf = new jsPDF({ compress: true, format: [pageWidth, 297], orientation: pageWidth > 297 ? "landscape" : "portrait" });
  for (const [i, table] of report.tables.entries()) {
    const width = table.headers.length === 3 ? [95, 45, 40] : table.headers.map(() => (pageWidth - 30) / table.headers.length);
    let y = 0;
    function header() {
      pdf.setFontSize(17).text(report.title + " · " + table.name, 15, 20);
      pdf.setFontSize(10).text(report.description, 15, 30);
      let x = 15;
      for (const [col, h] of table.headers.entries()) { pdf.text(h, x, 42); x += width[col]; }
      pdf.line(15, 45, pageWidth - 15, 45);
      y = 52;
    }
    if (i) pdf.addPage();
    header();
    if (!table.rows.length) pdf.text("Sin registros", 15, y);
    for (const row of table.rows) {
      const columns = row.map((v, col) => pdf.splitTextToSize(String(v), width[col] - 4) as string[]);
      for (let line = 0; line < Math.max(...columns.map(c => c.length)); line++) {
        if (y > 282) { pdf.addPage(); header(); }
        let x = 15;
        columns.forEach((lines, col) => { pdf.text(lines[line] ?? "", x, y); x += width[col]; });
        y += 5;
      }
      y += 2;
    }
  }
  return new Blob([pdf.output("arraybuffer")], { type: "application/pdf" });
}

// Drive convierte el libro completo (incluidas sus pestañas) a una hoja nativa.
export async function createSheet(report: Report, email: string) {
  const creds = ["CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN"].map(k => Deno.env.get("WA_REPORT_GOOGLE_" + k));
  if (creds.some(v => !v)) throw Error("Google Sheets aún no está configurado. Ofrece Excel o PDF.");
  const auth = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({
    client_id: creds[0]!, client_secret: creds[1]!, refresh_token: creds[2]!, grant_type: "refresh_token",
  }) });
  if (!auth.ok) throw Error("No se pudo autorizar Google Drive.");
  const headers = { Authorization: "Bearer " + (await auth.json()).access_token };
  const boundary = crypto.randomUUID();
  const metadata = { name: report.title + " · " + report.description, mimeType: "application/vnd.google-apps.spreadsheet" };
  const body = new Blob(["--" + boundary + "\r\nContent-Type: application/json\r\n\r\n", JSON.stringify(metadata),
    "\r\n--" + boundary + "\r\nContent-Type: " + XLSX_MIME + "\r\n\r\n", renderReport(report, "xlsx"), "\r\n--" + boundary + "--\r\n"]);
  const file = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST", headers: { ...headers, "Content-Type": "multipart/related; boundary=" + boundary }, body,
  });
  if (!file.ok) throw Error("Google Drive no pudo crear la hoja.");
  const { id } = await file.json();
  const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id);
  const shared = await fetch(url + "/permissions?sendNotificationEmail=false", { method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }),
  });
  if (!shared.ok) {
    await fetch(url, { method: "DELETE", headers });
    throw Error("Google Drive no pudo compartir la hoja con tu cuenta.");
  }
  return "https://docs.google.com/spreadsheets/d/" + id + "/edit";
}
