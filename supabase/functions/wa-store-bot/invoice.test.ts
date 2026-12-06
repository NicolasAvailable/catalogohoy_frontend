// deno test -A supabase/functions/wa-store-bot/invoice.test.ts
import { fmtBs, invoiceFilename, orderRate, renderInvoice, type InvoiceOrder } from "./invoice.ts";

const order: InvoiceOrder = {
  id: 2445, order_number: 60, name: "Nicolas", phone: "+58", nit: null, status: "pending",
  created_at: "2026-08-05T18:32:06Z", delivery_date: "2026-08-28", payment_method: "efectivo",
  products: [
    { name: "Gorra Azul", sku: "SKU-005", price: 8, total: 8, quantity: 1 },
    { name: "Gorra Roja", price: 10, total: 10, quantity: 1, addons: [{ name: "Bordado", price: 2 }] },
  ],
  total_usd: 18, total_bs: 15480, shipping_fee: 0, comments: "", payment_adjustment: null,
};
const store = { name: "Tienda Demo", logoUrl: null, symbol: "$", isVenezuela: true, taxRate: null, taxLabel: "IVA" };
const eq = (a: unknown, b: unknown) => { if (a !== b) throw Error(`esperaba ${b}, obtuve ${a}`); };

Deno.test("fmtBs usa formato es-VE", () => {
  eq(fmtBs(15480), "15.480,00");
  eq(fmtBs(1234567.891), "1.234.567,89");
});

Deno.test("la tasa sale del snapshot de la orden", () => {
  eq(orderRate(order), 860);
  eq(orderRate({ total_usd: 18, total_bs: 0 }), 0);
});

Deno.test("nombre del archivo", () => {
  eq(invoiceFilename(order, "bs"), "Nicolas - Orden 60 (Bs).pdf");
  eq(invoiceFilename({ ...order, name: "" , status: "completed" }, "reference"), "recibo-60.pdf");
  eq(invoiceFilename({ ...order, name: "a/b:c" }, "reference"), "a b c - Orden 60.pdf");
});

Deno.test("genera PDF en Bs y en la moneda del catálogo, incluso de varias páginas", async () => {
  for (const cur of ["reference", "bs"] as const) {
    const { blob } = await renderInvoice(order, store, cur, 860, true);
    eq(new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 5)), "%PDF-");
  }
  const big = { ...order, products: Array.from({ length: 60 }, (_, i) => ({ name: `Producto ${i}`, price: 1, total: 1, quantity: 1 })) };
  const { blob } = await renderInvoice(big, store, "bs", 860, true);
  if (blob.size < 1000) throw Error("PDF vacío");
});

Deno.test("sin tasa no hay factura en Bs", async () => {
  let threw = false;
  try { await renderInvoice(order, store, "bs", 0, false); } catch { threw = true; }
  eq(threw, true);
});
