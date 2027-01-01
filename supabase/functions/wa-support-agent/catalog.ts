import type Anthropic from "npm:@anthropic-ai/sdk@0.132.1";

// =============================================================================
// Terminar el catálogo por WhatsApp (pedido de Nicolas 2026-12-30).
//
// A quien se registró y no terminó el onboarding, cs-followups le escribe a la
// media hora ("te ayudo a terminarlo por aquí: mándame tus productos, fotos o
// PDF"). Con estas herramientas Otto carga los productos que el dueño manda
// (texto, fotos o PDF), pone nombre / descripción / logo y cierra el onboarding.
//
// Seguridad: solo actúa sobre catálogos del PROPIO remitente (dueño cuyo
// users.phone coincide con el número que escribe, últimos 10 dígitos) y solo
// sobre catálogos nuevos: con el onboarding sin terminar o creados hace menos
// de NEW_DAYS días. Nunca toca catálogos viejos ni de otro número.
// En simulación no escribe nada, salvo `catalogLive` (pruebas con cuentas
// propias).
// =============================================================================

// deno-lint-ignore no-explicit-any
type Admin = any;

export const NEW_DAYS = 14;
const MAX_PRODUCTS_PER_CALL = 60;
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

export type CatalogCtx = {
  phone: string;
  /** Fotos del cliente en el chat, en orden ("Foto 1" = photos[0]). */
  photos: string[];
  /** true = simulación sin escribir en la base. */
  dryRun: boolean;
};

type Target = {
  id: number; name: string; slug: string; onboarding_step: number | null; created_at: string; auth_user_id: string | null;
};

/** Catálogos nuevos del dueño que escribe. */
export async function catalogTargets(admin: Admin, phone: string): Promise<Target[]> {
  const last10 = digits(phone).slice(-10);
  if (last10.length < 10) return [];
  const { data: users } = await admin.from("users").select("id, phone, auth_user_id").ilike("phone", `%${last10.slice(-7)}`).limit(20);
  const owners = (users ?? []).filter((u: { phone: string }) => digits(u.phone).endsWith(last10));
  if (!owners.length) return [];
  const authByUser = new Map<number, string | null>(owners.map((u: { id: number; auth_user_id: string | null }) => [Number(u.id), u.auth_user_id]));
  const { data: links } = await admin.from("users_tenants").select("tenant_id, user_id")
    .in("user_id", [...authByUser.keys()]).eq("role", "owner");
  if (!links?.length) return [];
  const ownerOf = new Map((links as { tenant_id: number; user_id: number }[]).map((l) => [Number(l.tenant_id), Number(l.user_id)]));
  const { data: tenants } = await admin.from("tenants").select("id, name, slug, onboarding_step, created_at")
    .in("id", [...ownerOf.keys()]);
  const since = Date.now() - NEW_DAYS * 86_400_000;
  return ((tenants ?? []) as Omit<Target, "auth_user_id">[])
    .filter((t) => t.onboarding_step != null || Date.parse(t.created_at) >= since)
    .map((t) => ({ ...t, auth_user_id: authByUser.get(ownerOf.get(Number(t.id))!) ?? null }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

const link = (slug: string) => `https://${slug}.catalogohoy.com`;

export const CATALOG_TOOLS: Anthropic.Tool[] = [
  {
    name: "catalog_status",
    description:
      "Catálogos nuevos (sin terminar o recién creados) del dueño que escribe, con sus productos y categorías. Úsala antes de cargar " +
      "productos o cuando el cliente quiera terminar su catálogo por aquí. Si no devuelve ninguno, no puedes editar: guíalo al panel.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "catalog_add_products",
    description:
      "Crea productos en el catálogo del cliente (lo que mandó por texto, en fotos o en un PDF). Hasta 60 por llamada; si son más, llama " +
      "varias veces. Precio en USD salvo que el cliente diga otra moneda (pregúntale si no está claro). La categoría se crea si no existe. " +
      "photo_numbers: fotos del chat que van en ese producto (\"Foto 3\" → 3). Antes de crear muchos, confirma con el cliente la lista resumida.",
    input_schema: {
      type: "object",
      properties: {
        catalog_id: { type: "integer", description: "id de catalog_status" },
        products: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              price: { type: "number" },
              description: { type: "string" },
              category: { type: "string" },
              photo_numbers: { type: "array", items: { type: "integer" } },
            },
            required: ["name", "price"],
          },
        },
      },
      required: ["catalog_id", "products"],
    },
  },
  {
    name: "catalog_update_product",
    description: "Corrige un producto ya creado (nombre, precio, descripción, categoría) o le pone fotos del chat (photo_numbers, reemplaza las que tenía).",
    input_schema: {
      type: "object",
      properties: {
        catalog_id: { type: "integer" },
        product_id: { type: "integer" },
        name: { type: "string" },
        price: { type: "number" },
        description: { type: "string" },
        category: { type: "string" },
        photo_numbers: { type: "array", items: { type: "integer" } },
      },
      required: ["catalog_id", "product_id"],
    },
  },
  {
    name: "catalog_delete_products",
    description: "Borra productos del catálogo (p. ej. uno de prueba o uno que el cliente cargó mal). Solo con su confirmación: confirmed=true.",
    input_schema: {
      type: "object",
      properties: {
        catalog_id: { type: "integer" },
        product_ids: { type: "array", items: { type: "integer" } },
        confirmed: { type: "boolean", description: "true solo si el cliente ya dijo que sí" },
      },
      required: ["catalog_id", "product_ids"],
    },
  },
  {
    name: "catalog_update_store",
    description: "Cambia el nombre del catálogo, su descripción o el logo (logo_photo_number = foto del chat).",
    input_schema: {
      type: "object",
      properties: {
        catalog_id: { type: "integer" },
        name: { type: "string" },
        description: { type: "string" },
        logo_photo_number: { type: "integer" },
      },
      required: ["catalog_id"],
    },
  },
  {
    name: "catalog_finish_setup",
    description:
      "Da por terminado el registro del catálogo: al entrar a la app ya no le pide seguir el asistente inicial y va directo al panel. " +
      "Úsala cuando ya tenga nombre y productos y el cliente esté de acuerdo.",
    input_schema: { type: "object", properties: { catalog_id: { type: "integer" } }, required: ["catalog_id"] },
  },
];
export const CATALOG_TOOL_NAMES = new Set(CATALOG_TOOLS.map((t) => t.name));

function photosFor(cc: CatalogCtx, nums: unknown): { urls: string[]; bad: number[] } {
  const list = Array.isArray(nums) ? nums.map(Number).filter((n) => Number.isInteger(n)) : [];
  const bad = list.filter((n) => n < 1 || n > cc.photos.length);
  return { urls: list.filter((n) => !bad.includes(n)).map((n) => cc.photos[n - 1]), bad };
}

const textToHtml = (t: string) =>
  t.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`).join("");

async function categoryId(admin: Admin, t: Target, name: string, cache: Map<string, number>): Promise<number | null> {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (cache.has(key)) return cache.get(key)!;
  const { data: cats } = await admin.from("categories").select("id, name, position").eq("tenant_id", t.id).eq("is_view_all", false);
  for (const c of cats ?? []) cache.set(String(c.name).trim().toLowerCase(), Number(c.id));
  if (cache.has(key)) return cache.get(key)!;
  const maxPos = Math.max(0, ...(cats ?? []).map((c: { position: number | null }) => Number(c.position) || 0));
  const { data, error } = await admin.from("categories").insert({
    name: name.trim().slice(0, 80), tenant_id: t.id, auth_user_id: t.auth_user_id, position: maxPos + 1,
  }).select("id").single();
  if (error || !data) return null;
  cache.set(key, Number(data.id));
  return Number(data.id);
}

// deno-lint-ignore no-explicit-any
export async function runCatalogTool(admin: Admin, name: string, a: Record<string, any>, cc: CatalogCtx): Promise<unknown> {
  if (!cc.phone) return { error: "Solo por WhatsApp, con el número del dueño." };
  const targets = await catalogTargets(admin, cc.phone);
  if (name === "catalog_status") {
    if (!targets.length) {
      return { catalogos: [], nota: "Este número no tiene catálogos nuevos a su nombre. No puedes editar: si se registró con otro teléfono, que lo termine desde la app." };
    }
    const out = [];
    for (const t of targets.slice(0, 3)) {
      const [{ data: prods, count }, { data: cats }] = await Promise.all([
        admin.from("products").select("id, name, price, photos", { count: "exact" }).eq("tenant_id", t.id).order("position").limit(40),
        admin.from("categories").select("name").eq("tenant_id", t.id).eq("is_view_all", false).limit(30),
      ]);
      out.push({
        catalog_id: t.id, nombre: t.name, enlace: link(t.slug), registro_terminado: t.onboarding_step == null,
        productos_total: count ?? 0,
        productos: (prods ?? []).map((p: { id: number; name: string; price: number; photos: string[] | null }) =>
          ({ id: p.id, nombre: p.name, precio: Number(p.price), fotos: (p.photos ?? []).length })),
        categorias: (cats ?? []).map((c: { name: string }) => c.name),
      });
    }
    return { catalogos: out, fotos_en_el_chat: cc.photos.length };
  }

  const t = targets.find((x) => x.id === Number(a.catalog_id));
  if (!t) return { error: "Ese catálogo no es de este número o ya no es nuevo. Usa catalog_status." };

  if (name === "catalog_add_products") {
    const list = (Array.isArray(a.products) ? a.products : []).slice(0, MAX_PRODUCTS_PER_CALL);
    if (!list.length) return { error: "No mandaste productos." };
    const bad = list.flatMap((p: { photo_numbers?: unknown }) => photosFor(cc, p.photo_numbers).bad);
    if (bad.length) return { error: `No existe la foto ${[...new Set(bad)].join(", ")}. Hay ${cc.photos.length} foto(s) en el chat.` };
    const invalid = list.filter((p: { name?: string; price?: number }) => !String(p.name ?? "").trim() || !(Number(p.price) >= 0));
    if (invalid.length) return { error: `Faltan nombre o precio válido en ${invalid.length} producto(s).` };
    if (cc.dryRun) return { simulado: true, se_crearian: list.length };
    const { data: maxRow } = await admin.from("products").select("position").eq("tenant_id", t.id)
      .order("position", { ascending: false }).limit(1).maybeSingle();
    let pos = Number(maxRow?.position) || 0;
    const cache = new Map<string, number>();
    const created: { id: number; nombre: string }[] = [];
    const errors: string[] = [];
    for (const p of list) {
      const { data, error } = await admin.from("products").insert({
        tenant_id: t.id, auth_user_id: t.auth_user_id, name: String(p.name).trim().slice(0, 200),
        price: Math.round(Number(p.price) * 100) / 100,
        description: p.description ? textToHtml(String(p.description).slice(0, 2000)) : null,
        photos: photosFor(cc, p.photo_numbers).urls, position: ++pos,
      }).select("id, name").single();
      if (error || !data) { errors.push(`${p.name}: ${error?.message ?? "error"}`); continue; }
      created.push({ id: Number(data.id), nombre: data.name });
      if (p.category) {
        const cid = await categoryId(admin, t, String(p.category), cache);
        if (cid) await admin.from("product_categories").insert({ product_id: data.id, category_id: cid });
      }
    }
    return { creados: created.length, productos: created, errores: errors.length ? errors : undefined, enlace: link(t.slug) };
  }

  if (name === "catalog_update_product") {
    const { data: cur } = await admin.from("products").select("id").eq("tenant_id", t.id).eq("id", Number(a.product_id)).maybeSingle();
    if (!cur) return { error: "Producto no encontrado en ese catálogo." };
    const ph = photosFor(cc, a.photo_numbers);
    if (ph.bad.length) return { error: `No existe la foto ${ph.bad.join(", ")}. Hay ${cc.photos.length} foto(s) en el chat.` };
    // deno-lint-ignore no-explicit-any
    const patch: Record<string, any> = {};
    if (typeof a.name === "string" && a.name.trim()) patch.name = a.name.trim().slice(0, 200);
    if (a.price !== undefined && Number(a.price) >= 0) patch.price = Math.round(Number(a.price) * 100) / 100;
    if (typeof a.description === "string") patch.description = textToHtml(a.description.slice(0, 2000));
    if (ph.urls.length) patch.photos = ph.urls;
    if (cc.dryRun) return { simulado: true, cambiaria: Object.keys(patch) };
    if (Object.keys(patch).length) {
      const { error } = await admin.from("products").update(patch).eq("id", cur.id).eq("tenant_id", t.id);
      if (error) return { error: error.message };
    }
    if (typeof a.category === "string" && a.category.trim()) {
      const cid = await categoryId(admin, t, a.category, new Map());
      if (cid) {
        await admin.from("product_categories").delete().eq("product_id", cur.id);
        await admin.from("product_categories").insert({ product_id: cur.id, category_id: cid });
      }
    }
    return { actualizado: true, id: cur.id, cambios: [...Object.keys(patch), ...(a.category ? ["category"] : [])] };
  }

  if (name === "catalog_delete_products") {
    if (a.confirmed !== true) return { error: "Pregúntale antes si quiere borrarlos y vuelve a llamar con confirmed=true." };
    const ids = (Array.isArray(a.product_ids) ? a.product_ids : []).map(Number).filter(Boolean).slice(0, 100);
    if (!ids.length) return { error: "Indica los productos." };
    if (cc.dryRun) return { simulado: true, se_borrarian: ids.length };
    const { error, count } = await admin.from("products").delete({ count: "exact" }).eq("tenant_id", t.id).in("id", ids);
    if (error) return { error: error.message };
    return { borrados: count ?? 0 };
  }

  if (name === "catalog_update_store") {
    const ph = photosFor(cc, a.logo_photo_number !== undefined ? [a.logo_photo_number] : []);
    if (ph.bad.length) return { error: `No existe la foto ${ph.bad.join(", ")}. Hay ${cc.photos.length} foto(s) en el chat.` };
    const changed: string[] = [];
    if (cc.dryRun) return { simulado: true };
    if (typeof a.name === "string" && a.name.trim()) {
      const { error } = await admin.from("tenants").update({ name: a.name.trim().slice(0, 80), updated_at: new Date().toISOString() }).eq("id", t.id);
      if (error) return { error: error.message };
      changed.push("nombre");
    }
    // deno-lint-ignore no-explicit-any
    const cfg: Record<string, any> = {};
    if (typeof a.description === "string") { cfg.description = textToHtml(a.description.slice(0, 3000)); changed.push("descripción"); }
    if (ph.urls.length) { cfg.logo = ph.urls[0]; changed.push("logo"); }
    if (Object.keys(cfg).length) {
      const { data: row } = await admin.from("tenant_ecommerce_config").select("tenant_id").eq("tenant_id", t.id).maybeSingle();
      const { error } = row
        ? await admin.from("tenant_ecommerce_config").update({ ...cfg, updated_at: new Date().toISOString() }).eq("tenant_id", t.id)
        : await admin.from("tenant_ecommerce_config").insert({ tenant_id: t.id, ...cfg });
      if (error) return { error: error.message };
    }
    return { actualizado: changed, enlace: link(t.slug) };
  }

  if (name === "catalog_finish_setup") {
    if (cc.dryRun) return { simulado: true };
    if (t.onboarding_step != null) {
      const { error } = await admin.from("tenants").update({ onboarding_step: null }).eq("id", t.id);
      if (error) return { error: error.message };
    }
    return { terminado: true, enlace: link(t.slug), panel: "https://auth.catalogohoy.com" };
  }
  return { error: `Herramienta desconocida: ${name}` };
}
