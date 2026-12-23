// support-kb-sync — carga el centro de ayuda (help.catalogohoy.com/kb.json,
// generado en cada build por apps/help/scripts/gen-kb.mjs) en la tabla
// `support_kb`, que Otto (wa-support-agent) consulta con la RPC
// `support_kb_search`. Lo llama un cron cada hora (pg_cron + pg_net) y se
// puede llamar a mano. Idempotente: si kb.json no cambió, no hace nada.
// Solo lee contenido público, por eso no pide secreto (verify_jwt=false).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const KB_URL = Deno.env.get("SUPPORT_KB_URL") ?? "https://help.catalogohoy.com/kb.json";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

type Node = {
  id: string; type: "article" | "category"; slug: string; title: string; description?: string;
  category?: string; category_title?: string; url?: string; text?: string; related?: string[];
};

Deno.serve(async (req) => {
  let force = new URL(req.url).searchParams.get("force") === "1";
  type Kb = { generated_at?: string; nodes?: Node[]; edges?: unknown[] };
  let kb: Kb | null = null;
  // Carga manual (antes de publicar el centro de ayuda): POST con el kb.json en
  // el cuerpo y `x-test-secret` = wa_support_ai_settings.test_secret.
  const secret = req.headers.get("x-test-secret");
  if (req.method === "POST" && secret && secret.length >= 24) {
    const { data: s } = await admin.from("wa_support_ai_settings").select("test_secret").eq("id", 1).maybeSingle();
    if (!s?.test_secret || s.test_secret !== secret) return json({ error: "Forbidden" }, 403);
    kb = await req.json().catch(() => null) as Kb | null;
    force = true;
  } else {
    const res = await fetch(KB_URL, { headers: { "Cache-Control": "no-cache" } });
    if (!res.ok) return json({ error: `kb.json ${res.status}` }, 502);
    kb = await res.json().catch(() => null) as Kb | null;
  }
  if (!kb?.nodes?.length) return json({ error: "kb.json vacío o inválido" }, 502);

  const { data: st } = await admin.from("support_kb_sync").select("generated_at").eq("id", 1).maybeSingle();
  if (!force && st?.generated_at && st.generated_at === kb.generated_at) {
    return json({ ok: true, unchanged: true, generated_at: kb.generated_at });
  }

  const rows = kb.nodes
    .filter((n) => n.id && n.title && (n.type === "article" || n.type === "category"))
    .map((n) => ({
      id: n.id,
      type: n.type,
      slug: n.slug,
      title: n.title,
      description: n.description ?? null,
      category: n.category ?? null,
      category_title: n.category_title ?? null,
      url: n.url ?? null,
      content: n.text ?? null,
      related: n.related ?? [],
      title_norm: norm(n.title),
      desc_norm: norm(n.description),
      content_norm: norm(n.text),
      updated_at: new Date().toISOString(),
    }));

  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await admin.from("support_kb").upsert(rows.slice(i, i + 100), { onConflict: "id" });
    if (error) return json({ error: error.message }, 500);
  }
  // Artículos que ya no existen en el centro de ayuda.
  const ids = new Set(rows.map((r) => r.id));
  const { data: existing } = await admin.from("support_kb").select("id");
  const stale = (existing ?? []).map((r) => r.id as string).filter((id) => !ids.has(id));
  if (stale.length) await admin.from("support_kb").delete().in("id", stale);

  await admin.from("support_kb_sync").upsert({
    id: 1, generated_at: kb.generated_at ?? null, synced_at: new Date().toISOString(),
    nodes: rows.length, edges: kb.edges?.length ?? 0,
  });
  return json({ ok: true, nodes: rows.length, removed: stale.length, generated_at: kb.generated_at });
});
