import { useQuery } from "@tanstack/react-query";

const candidates = [
  { slug: "comercializadora-ds", name: "Comercializadora DS", sector: "Moda mayorista" },
  { slug: "delineat-ve", name: "Delineat.ve", sector: "Belleza" },
  { slug: "distribuidoramotofox", name: "Distribuidora Motofox", sector: "Repuestos de moto" },
  { slug: "bethel-collection", name: "Bethel Collection", sector: "Joyería" },
  { slug: "a1-caraudio", name: "A1 Caraudio", sector: "Audio" },
  { slug: "luana-store", name: "Luana Store", sector: "Manicura" },
  { slug: "woman-boutique", name: "Woman Boutique", sector: "Moda y calzado" },
  { slug: "carneando", name: "Carneando", sector: "Carnicería" },
  { slug: "fabimar", name: "Fabimar", sector: "Pescados y mariscos" },
];

interface StoreResult {
  slug: string;
  tenant_ecommerce_config: { logo: string | null; banner: string | null };
  products: { count: number }[];
}

async function eligibleCatalogs({ signal }: { signal: AbortSignal }) {
  const query = new URLSearchParams({
    select: "slug,tenant_ecommerce_config!inner(logo,banner),products(count)",
    slug: `in.(${candidates.map(store => store.slug).join(",")})`,
    plan_id: "in.(basico,pro,avanzado,enterprise)",
    plan_expired: "is.false",
    is_demo: "is.false",
    and: `(or(plan_expires_at.is.null,plan_expires_at.gt.${new Date().toISOString()}),or(stripe_subscription_status.is.null,stripe_subscription_status.eq.active))`,
    "tenant_ecommerce_config.is_visible": "is.true",
    "products.or": "(is_hidden.is.false,is_hidden.is.null)",
  });
  const response = await fetch(`https://yvkurjivijnhliofmfmj.supabase.co/rest/v1/tenants?${query}`, {
    headers: { apikey: "sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs" },
    signal,
  });
  if (!response.ok) throw new Error("No se pudieron verificar los catálogos destacados");
  const rows: StoreResult[] = await response.json();
  // La captura del catálogo ya está en /public, así que basta con logo y productos.
  const eligible = new Set(rows.filter(row => row.tenant_ecommerce_config.logo?.trim()
    && row.products[0]?.count > 5).map(row => row.slug));
  return candidates.filter(store => eligible.has(store.slug));
}

export function useFeaturedCatalogs() {
  return useQuery({ queryKey: ["featured-catalogs"], queryFn: eligibleCatalogs, staleTime: 60_000 });
}

/** Tiendas con plan pago vigente y catálogo visible (sin exigir banner). */
async function activeStores(slugs: string[], signal: AbortSignal) {
  const query = new URLSearchParams({
    select: "slug,tenant_ecommerce_config!inner(is_visible)",
    slug: `in.(${slugs.join(",")})`,
    plan_id: "in.(basico,pro,avanzado,enterprise)",
    plan_expired: "is.false",
    is_demo: "is.false",
    and: `(or(plan_expires_at.is.null,plan_expires_at.gt.${new Date().toISOString()}),or(stripe_subscription_status.is.null,stripe_subscription_status.eq.active))`,
    "tenant_ecommerce_config.is_visible": "is.true",
  });
  const response = await fetch(`https://yvkurjivijnhliofmfmj.supabase.co/rest/v1/tenants?${query}`, {
    headers: { apikey: "sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs" },
    signal,
  });
  if (!response.ok) throw new Error("No se pudieron verificar las tiendas");
  const rows: { slug: string }[] = await response.json();
  return new Set(rows.map(row => row.slug));
}

export function useActiveStores(slugs: string[]) {
  return useQuery({ queryKey: ["active-stores", slugs], queryFn: ({ signal }) => activeStores(slugs, signal), staleTime: 60_000 });
}
