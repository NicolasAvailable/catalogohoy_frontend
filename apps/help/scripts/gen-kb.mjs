// Genera dist/kb.json: el centro de ayuda como grafo (artículos, secciones y
// sus relaciones) para la base de conocimiento de Otto (wa-support-agent).
// La edge function `support-kb-sync` lo lee de https://help.catalogohoy.com/kb.json
// y lo carga en la tabla `support_kb` (búsqueda rápida en Postgres).
// Corre después del build: `vite-react-ssg build && ... && node scripts/gen-kb.mjs`.
import { build } from "esbuild";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://help.catalogohoy.com";
const tmp = mkdtempSync(join(tmpdir(), "help-kb-"));
const out = join(tmp, "content.mjs");

await build({
  entryPoints: [join(root, "src/content/index.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: out,
  logLevel: "error",
});
const { categories } = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const strip = (s) => String(s ?? "").replace(/\*\*/g, "").replace(/`/g, "");
const blockText = (b) => {
  if (b.type === "paragraph" || b.type === "note") return strip(b.text);
  if (b.type === "heading") return `\n## ${strip(b.text)}`;
  if (b.type === "list") return b.items.map((i) => `• ${strip(i)}`).join("\n");
  if (b.type === "steps") return b.items.map((i, n) => `${n + 1}. ${strip(i.text)}`).join("\n");
  return "";
};

const nodes = [];
const edges = [];
for (const c of categories) {
  nodes.push({
    id: `category:${c.slug}`,
    type: "category",
    slug: c.slug,
    title: c.title,
    description: c.description,
    url: `${SITE}/c/${c.slug}`,
    text: c.description,
  });
  for (const a of c.articles) {
    nodes.push({
      id: `article:${a.slug}`,
      type: "article",
      slug: a.slug,
      title: a.title,
      description: a.description,
      category: c.slug,
      category_title: c.title,
      url: `${SITE}/a/${a.slug}`,
      text: a.blocks.map(blockText).filter(Boolean).join("\n").trim(),
      related: a.related ?? [],
    });
    edges.push({ from: `article:${a.slug}`, to: `category:${c.slug}`, type: "in_category" });
    for (const r of a.related ?? []) edges.push({ from: `article:${a.slug}`, to: `article:${r}`, type: "related" });
  }
}

const dist = join(root, "dist");
if (!existsSync(dist)) mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, "kb.json"), JSON.stringify({ generated_at: new Date().toISOString(), site: SITE, nodes, edges }));
console.log(`[gen-kb] ${nodes.length} nodos, ${edges.length} relaciones → dist/kb.json`);
