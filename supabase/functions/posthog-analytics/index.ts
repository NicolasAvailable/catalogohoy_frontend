import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const POSTHOG_HOST = "https://us.posthog.com";
const POSTHOG_KEY = Deno.env.get("POSTHOG_PERSONAL_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

// ─── PostHog HogQL helper ──────────────────────────────────────
async function hogql<T = Record<string, unknown>[]>(
  query: string
): Promise<T> {
  const res = await fetch(`${POSTHOG_HOST}/api/projects/@current/query/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${POSTHOG_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PostHog query failed (${res.status}): ${text}`);
  }
  const data = await res.json();
  return data.results as T;
}

// ─── Query builders ────────────────────────────────────────────

function pageViewsTodayQuery(slug: string): string {
  return `
    SELECT toStartOfHour(timestamp) AS hour, count() AS total
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND timestamp >= toStartOfDay(now())
    GROUP BY hour
    ORDER BY hour`;
}

function pageViewsMonthQuery(slug: string): string {
  return `
    SELECT toStartOfDay(timestamp) AS day, count() AS total
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND timestamp >= now() - INTERVAL 30 DAY
    GROUP BY day
    ORDER BY day`;
}

function pageViewsYearQuery(slug: string): string {
  return `
    SELECT toStartOfMonth(timestamp) AS month, count() AS total
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND timestamp >= now() - INTERVAL 12 MONTH
    GROUP BY month
    ORDER BY month`;
}

// ─── Periodo ───────────────────────────────────────────────────
// Métricas manda `from`/`to` (ISO, [from, to)) para filtrar por periodo. Sin
// ellos se usan los últimos 30 días, como antes. `w` es el filtro HogQL.
type Window = { w: string; prev: string; from: string; to: string; days: number };

function hogTs(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function buildWindow(from?: unknown, to?: unknown): Window | null {
  const now = new Date();
  let start = new Date(now.getTime() - 30 * 86400000);
  let end = now;
  if (from !== undefined || to !== undefined) {
    const f = new Date(String(from));
    const t = new Date(String(to));
    if (isNaN(f.getTime()) || isNaN(t.getTime()) || t <= f) return null;
    if (t.getTime() - f.getTime() > 400 * 86400000) return null;
    start = f;
    end = t;
  }
  const len = end.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - len);
  const range = (a: Date, b: Date) =>
    `timestamp >= toDateTime('${hogTs(a)}', 'UTC') AND timestamp < toDateTime('${hogTs(b)}', 'UTC')`;
  return {
    w: range(start, end),
    prev: range(prevStart, start),
    from: start.toISOString(),
    to: end.toISOString(),
    days: Math.ceil(len / 86400000),
  };
}

function rangeDaysQuery(slug: string, win: Window): string {
  return `
    SELECT toStartOfDay(timestamp) AS day, count() AS total
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}
    GROUP BY day
    ORDER BY day`;
}

function metricsQuery(slug: string, win: Window): string {
  return `
    SELECT
      count() AS pageviews,
      count(DISTINCT $session_id) AS sessions,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}`;
}

function activeHoursQuery(slug: string, win: Window): string {
  return `
    SELECT
      toDayOfWeek(timestamp) AS dow,
      toHour(timestamp) AS hour,
      count() AS pageviews,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}
    GROUP BY dow, hour
    ORDER BY dow, hour`;
}

function breakdownQuery(slug: string, prop: string, win: Window): string {
  return `
    SELECT
      properties.${prop} AS label,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}
      AND properties.${prop} IS NOT NULL
      AND properties.${prop} != ''
    GROUP BY label
    ORDER BY unique_users DESC
    LIMIT 5`;
}

// Métricas → Visión general: mismo conteo que metricsQuery, pero del periodo
// ANTERIOR del mismo largo (para la variación "vs. periodo anterior").
function previousMetricsQuery(slug: string, win: Window): string {
  return `
    SELECT
      count() AS pageviews,
      count(DISTINCT $session_id) AS sessions,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.prev}`;
}

// Métricas → Productos: fichas más abiertas (evento `product_viewed` del
// catálogo público, ver PosthogService.captureStorefront).
function topViewedProductsQuery(slug: string, win: Window): string {
  return `
    SELECT
      toString(properties.product_id) AS product_id,
      any(properties.product_name) AS product_name,
      count() AS views,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = 'product_viewed'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}
    GROUP BY product_id
    ORDER BY views DESC
    LIMIT 10`;
}

// Métricas → Visitas: de dónde llegan (utm_source si viene, si no el dominio
// que refirió; "$direct" = entró directo / app sin referrer).
function sourcesQuery(slug: string, win: Window): string {
  return `
    SELECT
      coalesce(nullIf(toString(properties.utm_source), ''), nullIf(toString(properties.$referring_domain), ''), '$direct') AS source,
      count(DISTINCT distinct_id) AS unique_users
    FROM events
    WHERE event = '$pageview'
      AND properties.tenant_slug = '${slug}'
      AND ${win.w}
    GROUP BY source
    ORDER BY unique_users DESC
    LIMIT 15`;
}

// ─── Data transformers ─────────────────────────────────────────

function toTimeSeries(
  rows: [string, number][]
): { x: number; y: number }[] {
  return rows.map(([ts, count]) => ({
    x: new Date(ts).getTime(),
    y: count,
  }));
}

function buildDonut(
  rows: [string, number][]
): { uniqueVisitors: number; series: number[]; labels: string[] } {
  const total = rows.reduce((sum, [, v]) => sum + v, 0);
  if (total === 0) return { uniqueVisitors: 0, series: [], labels: [] };
  return {
    uniqueVisitors: total,
    series: rows.map(([, v]) => Math.round((v / total) * 100)),
    labels: rows.map(([label]) => label),
  };
}

function buildActiveHours(
  rows: [number, number, number, number][]
): { byPageViews: number[][]; byUniqueUsers: number[][] } {
  // 7x24 matrices — index 0 = Sunday (PostHog toDayOfWeek: 1=Mon..7=Sun)
  const byPageViews: number[][] = Array.from({ length: 7 }, () =>
    new Array(24).fill(0)
  );
  const byUniqueUsers: number[][] = Array.from({ length: 7 }, () =>
    new Array(24).fill(0)
  );

  for (const [dow, hour, pv, uu] of rows) {
    // PostHog toDayOfWeek: 1=Monday..7=Sunday → remap to 0=Sunday
    const dayIndex = dow === 7 ? 0 : dow;
    byPageViews[dayIndex][hour] = pv;
    byUniqueUsers[dayIndex][hour] = uu;
  }

  return { byPageViews, byUniqueUsers };
}

// ─── Main handler ──────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Auth check
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } }
  );
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return json({ error: "Unauthorized" }, 401);

  // Get slug from body
  const { slug, from, to } = (await req.json()) as { slug: string; from?: string; to?: string };
  if (!slug) return json({ error: "slug is required" }, 400);
  // El slug va dentro del HogQL: solo aceptamos el formato de slug de tienda.
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    return json({ error: "invalid slug" }, 400);
  }

  const win = buildWindow(from, to);
  if (!win) return json({ error: "invalid range" }, 400);

  if (!POSTHOG_KEY) {
    console.error("POSTHOG_PERSONAL_KEY not configured");
    return json({ error: "PostHog not configured" }, 500);
  }

  try {
    // Run all queries in parallel
    const [
      todayRows,
      monthRows,
      yearRows,
      metricsRows,
      activeHoursRows,
      browserRows,
      osRows,
      deviceRows,
      languageRows,
      previousRows,
      topViewedRows,
      sourceRows,
      rangeDayRows,
    ] = await Promise.all([
      hogql<[string, number][]>(pageViewsTodayQuery(slug)),
      hogql<[string, number][]>(pageViewsMonthQuery(slug)),
      hogql<[string, number][]>(pageViewsYearQuery(slug)),
      hogql<[number, number, number][]>(metricsQuery(slug, win)),
      hogql<[number, number, number, number][]>(activeHoursQuery(slug, win)),
      hogql<[string, number][]>(breakdownQuery(slug, "$browser", win)),
      hogql<[string, number][]>(breakdownQuery(slug, "$os", win)),
      hogql<[string, number][]>(breakdownQuery(slug, "$device_type", win)),
      hogql<[string, number][]>(breakdownQuery(slug, "$browser_language", win)),
      // Extras de Métricas: si alguno falla, el resto del panel sigue.
      hogql<[number, number, number][]>(previousMetricsQuery(slug, win)).catch(() => null),
      hogql<[string, string, number, number][]>(topViewedProductsQuery(slug, win)).catch(() => null),
      hogql<[string, number][]>(sourcesQuery(slug, win)).catch(() => null),
      hogql<[string, number][]>(rangeDaysQuery(slug, win)).catch(() => null),
    ]);
    const [prevPageviews, prevSessions, prevUniqueUsers] = previousRows?.[0] ?? [0, 0, 0];

    const [pageviews, sessions, uniqueUsers] = metricsRows[0] ?? [0, 0, 0];

    const analyticsData = {
      pageViews: {
        series: {
          today: [{ name: "Visitas", data: toTimeSeries(todayRows) }],
          "one-month": [{ name: "Visitas", data: toTimeSeries(monthRows) }],
          "one-year": [{ name: "Visitas", data: toTimeSeries(yearRows) }],
        },
      },
      sessions: { amount: sessions, labels: [], series: [] },
      pageViewsMetric: { amount: pageviews, labels: [], series: [] },
      users: { amount: uniqueUsers, labels: [], series: [] },
      activeHours: buildActiveHours(activeHoursRows),
      browser: buildDonut(browserRows),
      os: buildDonut(osRows),
      device: buildDonut(deviceRows),
      language: buildDonut(languageRows),
      previous: previousRows
        ? { pageviews: prevPageviews, sessions: prevSessions, uniqueUsers: prevUniqueUsers }
        : null,
      topViewedProducts: (topViewedRows ?? []).map(([productId, name, views, uniqueUsers]) => ({
        productId,
        name: name ?? "",
        views,
        uniqueUsers,
      })),
      sources: (sourceRows ?? []).map(([source, uniqueUsers]) => ({ source, uniqueUsers })),
      // Periodo que se usó (el front lo compara con el que pidió) y visitas
      // por día dentro de ese periodo.
      range: { from: win.from, to: win.to },
      rangeDays: rangeDayRows ? toTimeSeries(rangeDayRows) : null,
    };

    return json(analyticsData);
  } catch (err) {
    console.error("posthog-analytics error:", err);
    return json({ error: (err as Error).message }, 500);
  }
});
