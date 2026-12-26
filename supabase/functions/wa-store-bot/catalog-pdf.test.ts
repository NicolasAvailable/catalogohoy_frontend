// deno test --node-modules-dir=none --allow-net catalog-pdf.test.ts
import {
  cardPrice, type CatalogProduct, type CatalogStore, formatPrice, groupByCategory, isSoldOut, pdfText, renderCatalogPdf,
} from "./catalog-pdf.ts";
import { imageKind, shrink } from "../wa-catalog-thumbs/thumbs.ts";

const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
};
const product = (over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id: 1, name: "Camisa", description: null, price: 10, price_promotional: null, stock: 5, is_sold_out: false, photos: [],
  is_sized: false, sizes: null, is_variant: false, variants: null, sell_base: true, is_wholesale: false, wholesale_tiers: null,
  product_categories: [], ...over,
});
const store: CatalogStore = {
  name: "Tienda ✨ Ñandú", url: "https://demo.catalogohoy.com", logo: null, symbol: "S/", accent: [20, 20, 20], decimal: ".",
  thousand: ",", showPrices: true, showReference: true, hideSoldOut: false, categoriesAz: false, bsRate: 0, maxProducts: null,
};

Deno.test("precio de la tarjeta: oferta, variantes sin producto base y sin precio", () => {
  eq(cardPrice(product({ price_promotional: 8 })), { from: false, price: 8, before: 10 });
  eq(cardPrice(product()), { from: false, price: 10, before: null });
  const variants = [{ name: "S", price: 7, stock: 0 }, { name: "M", price: 9, stock: 1 }, { name: "L", price: 12, stock: null }];
  eq(cardPrice(product({ is_variant: true, sell_base: false, variants })), { from: true, price: 9, before: null });
  eq(cardPrice(product({ price: 0 })), null);
});

Deno.test("agotado: marcado, stock 0, tallas en 0; ilimitado no", () => {
  eq([product({ is_sold_out: true }), product({ stock: 0 }), product({ stock: null }),
    product({ stock: null, is_sized: true, sizes: [{ name: "S", stock: 0 }] }),
    product({ stock: null, is_sized: true, sizes: [{ name: "S", stock: 2 }] })].map(isSoldOut), [true, true, false, true, false]);
});

Deno.test("cada producto sale una sola vez, en el orden de su categoría", () => {
  const pc = (category_id: number, category_position: number | null = null) => ({ category_id, category_position });
  const list = [
    product({ id: 1, product_categories: [pc(1, 2), pc(2)] }), product({ id: 2, product_categories: [pc(1, 1)] }),
    product({ id: 3 }), product({ id: 4, product_categories: [pc(1)] }),
  ];
  const s = groupByCategory(list, [{ id: 1, name: "A" }, { id: 2, name: "B" }]);
  eq(s.map((x) => [x.title, x.products.map((p) => p.id)]), [["A", [2, 1, 4]], ["Otros productos", [3]]]);
});

Deno.test("formato de precio y texto imprimible", () => {
  eq([formatPrice(1234567, ",", "."), formatPrice(1234.5, ".", ",")], ["1.234.567", "1,234.50"]);
  eq(pdfText("🔥 Oferta  «Año» 10€ ✅"), "Oferta «Año» 10€");
});

Deno.test("reduce la foto y pone blanco en lo transparente", () => {
  const out = shrink({ data: new Uint8ClampedArray(8 * 4 * 4), width: 8, height: 4 }, 4);
  eq([out.width, out.height, [...out.data.slice(0, 4)]], [4, 2, [255, 255, 255, 255]]);
  eq(imageKind(new TextEncoder().encode("RIFF0000WEBPVP8 ")), "webp");
  eq(imageKind(new TextEncoder().encode("<svg></svg>")), null);
});

Deno.test("genera el PDF de varias páginas aunque no haya fotos", async () => {
  const products = Array.from({ length: 40 }, (_, i) => product({ id: i, name: `Producto con nombre largo número ${i} 😀`, description: "texto ".repeat(60) }));
  const pdf = renderCatalogPdf(store, groupByCategory(products, []), new Map(), (h) => h, { showPrices: true, subtitle: "Catálogo", date: "hoy" });
  eq(new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 5)), "%PDF-");
});
