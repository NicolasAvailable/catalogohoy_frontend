import {
  ArrowLeft,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Eye,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  MapPin,
  MessageCircle,
  Monitor,
  PanelBottom,
  Save,
  Search,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  Truck,
  Type,
} from "lucide-react";
import type { CSSProperties } from "react";
import { DOMAIN, P, Sonner, Veil } from "../AdminFrame";
import "../admin-tour.css";
import "../scenes.css";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Editar catálogo (/admin/catalog/edit, sección Tema): se prueban varios temas
// curados y la vista previa del celular cambia al instante; al final se
// guarda. Los temas y sus colores salen de DESIGN_THEMES del panel real.
// Duración 18 s.

export const EDITOR_MS = 18000;
export const editorSteps = [
  { id: "general", label: "Editor", from: 0 },
  { id: "temas", label: "Temas", from: 6 },
  { id: "probar", label: "Probar estilos", from: 22 },
  { id: "color", label: "Color principal", from: 64 },
  { id: "guardar", label: "Guardar", from: 73 },
] as const;

type Theme = {
  id: string; name: string; color: string; btnText: string; bg: string; surface: string; border: string;
  text: string; muted: string; font: string; shape: number; style: "solid" | "outline" | "soft"; brutal?: boolean; pattern?: boolean;
};

const F = { inter: "Inter, sans-serif", play: "'Playfair Display', serif", pop: "Poppins, sans-serif", grot: "'Space Grotesk', sans-serif", nun: "Nunito, sans-serif" };
const themes: Theme[] = [
  { id: "claro", name: "Claro", color: "#4f46e5", btnText: "#fff", bg: "#ffffff", surface: "#ffffff", border: "#e8e8ec", text: "#111827", muted: "#6b7280", font: F.inter, shape: 7, style: "solid" },
  { id: "mineral", name: "Mineral", color: "#1c1917", btnText: "#fff", bg: "#fbf3ea", surface: "#fffaf4", border: "#eadccb", text: "#1c1917", muted: "#78716c", font: F.inter, shape: 7, style: "outline" },
  { id: "arena", name: "Arena", color: "#9a5b25", btnText: "#fff", bg: "#f7f1e8", surface: "#fffdf9", border: "#eadfcd", text: "#3a2a1a", muted: "#86735c", font: F.play, shape: 99, style: "outline" },
  { id: "algodon", name: "Algodón", color: "#9d2c6b", btnText: "#fff", bg: "linear-gradient(170deg,#e7a3d4,#f5c9de)", surface: "#ffffff8c", border: "#ffffffb3", text: "#3a0d27", muted: "#7a3a5f", font: F.play, shape: 7, style: "soft" },
  { id: "atardecer", name: "Atardecer", color: "#ffffff", btnText: "#8b2e5a", bg: "linear-gradient(170deg,#8b2e5a,#e0573f,#4f46e5)", surface: "#ffffff1f", border: "#ffffff40", text: "#ffffff", muted: "#f3d6dc", font: F.pop, shape: 99, style: "outline" },
  { id: "crepusculo", name: "Crepúsculo", color: "#f0c3f4", btnText: "#2f2a5e", bg: "linear-gradient(170deg,#2f2a5e,#8a4c9c)", surface: "#ffffff1a", border: "#ffffff33", text: "#f7f3ff", muted: "#d3c6ea", font: F.nun, shape: 99, style: "solid" },
  { id: "electrico", name: "Eléctrico", color: "#ffffff", btnText: "#1d4ed8", bg: "linear-gradient(170deg,#1d4ed8,#c026d3)", surface: "#ffffff1f", border: "#ffffff40", text: "#ffffff", muted: "#dbe4ff", font: F.grot, shape: 99, style: "solid" },
  { id: "bloque", name: "Bloque", color: "#d35bd7", btnText: "#fff", bg: "#6d28d9", surface: "#8b3fe6", border: "#111111", text: "#ffffff", muted: "#eadcff", font: F.grot, shape: 2, style: "solid", brutal: true },
  { id: "cuadricula", name: "Cuadrícula", color: "#111111", btnText: "#fff", bg: "#e6f4c4", surface: "#ffffff", border: "#111111", text: "#111111", muted: "#3f4a2a", font: F.grot, shape: 99, style: "outline", brutal: true, pattern: true },
  { id: "jade", name: "Jade", color: "#c6f432", btnText: "#0e3b3a", bg: "linear-gradient(170deg,#0e3b3a,#1f6f5c,#2a8f7e)", surface: "#0a2a2a99", border: "#c6f43233", text: "#e9fbb0", muted: "#a9d6c4", font: F.play, shape: 99, style: "solid" },
  { id: "lago", name: "Lago", color: "#38bdf8", btnText: "#0b1120", bg: "#0b1120", surface: "#111a2e", border: "#1d2942", text: "#e6e9f2", muted: "#8b98b0", font: F.inter, shape: 7, style: "outline" },
  { id: "carbon", name: "Carbón", color: "#f5f5f4", btnText: "#111110", bg: "#111110", surface: "#191918", border: "#2a2a28", text: "#f5f5f4", muted: "#a8a29e", font: F.inter, shape: 2, style: "solid" },
];
const byId = (id: string) => themes.find(t => t.id === id)!;

/** Orden en que se prueban los temas (con el tiempo del clic). */
const T = { tema: 6, save: 74 };
const picks: [string, number][] = [["jade", 14], ["atardecer", 24], ["electrico", 34], ["bloque", 44], ["arena", 54]];
const ACCENT = { t: 66, color: "#e0573f" };

const tl = timeline("edt");
const shownTheme = (i: number) => {
  // Claro (de arranque) y luego cada tema elegido hasta el siguiente clic.
  const starts = [0, ...picks.map(([, t]) => t + 0.4)];
  return tl.show(starts[i], i < starts.length - 1 ? starts[i + 1] + 0.8 : 100, "none", 0.8);
};
const A = {
  general: tl.on(0, T.tema + 0.4),
  tema: tl.on(T.tema + 0.4),
  navGeneral: tl.frames([[0, "background:#eef3ff"], [T.tema + 0.3, "background:#eef3ff"], [T.tema + 0.4, "background:transparent"]], "linear"),
  navTema: tl.frames([[0, "background:transparent"], [T.tema + 0.3, "background:transparent"], [T.tema + 0.4, "background:#eef3ff"]], "linear"),
  save: tl.frames([[0, "opacity:.45"], [picks[0][1], "opacity:.45"], [picks[0][1] + 0.4, "opacity:1"]], "linear"),
  savePress: tl.press(T.save),
  saved: tl.show(T.save + 0.6, 90, "translateY(-8px)", 0.8),
  scrollPhone: tl.frames([[0, "transform:none"], [78, "transform:none"], [84, "transform:translateY(-120px)"], [92, "transform:translateY(-120px)"], [95, "transform:none"]]),
  panelScroll: tl.frames([[0, "transform:none"], [61, "transform:none"], [63, "transform:translateY(-150px)"]]),
  accentPick: tl.on(ACCENT.t + 0.3),
  accentOld: tl.on(0, ACCENT.t + 0.3),
};
const tileSel = (id: string) => {
  const idx = picks.findIndex(([pid]) => pid === id);
  if (id === "claro") return tl.on(0, picks[0][1] + 0.4);
  if (idx < 0) return { opacity: 0 } as CSSProperties;
  const from = picks[idx][1] + 0.4;
  const to = idx < picks.length - 1 ? picks[idx + 1][1] + 0.4 : 100;
  return tl.on(from, to);
};

const THEME_STYLES = [0, 1, 2, 3, 4, 5].map(i => shownTheme(i));
const TILE_SEL: Record<string, CSSProperties> = Object.fromEntries(themes.map(t => [t.id, tileSel(t.id)]));

const btnCss = (t: Theme, color = t.color): CSSProperties => ({
  borderRadius: t.shape,
  background: t.style === "solid" ? color : t.style === "soft" ? `${color}26` : "transparent",
  color: t.style === "solid" ? t.btnText : color,
  border: t.brutal ? "1.5px solid #111" : `1px solid ${t.style === "soft" ? "transparent" : color}`,
  boxShadow: t.brutal ? "2px 2px 0 #111" : undefined,
});
const card = (t: Theme): CSSProperties => ({
  background: t.surface, borderColor: t.border, borderRadius: t.brutal ? 3 : 8,
  boxShadow: t.brutal ? "2px 2px 0 #111" : undefined, borderWidth: t.brutal ? 1.5 : 1,
  backdropFilter: t.surface.length > 7 ? "blur(6px)" : undefined,
});

const cats = ["Ver todos", "Gorras", "Pantalones", "Camisetas"];
const items = [
  { name: "Ranch Life", price: 215, photo: P(1) }, { name: "Gamu Ranch", price: 195, photo: P(2) },
  { name: "Cuerno Bravo", price: 225, photo: P(3) }, { name: "Beniu", price: 195, photo: P(4) },
  { name: "Fit Placa Premium", price: 350, photo: P(5) }, { name: "Factory SnapBack", price: 185, photo: P(6) },
];

/** La tienda de Comercializadora DS dentro del celular, con un tema aplicado. */
const StoreMini = ({ t, accent }: { t: Theme; accent?: string }) => {
  const color = accent ?? t.color;
  return (
    <div className={`edt-store ${t.pattern ? "is-grid" : ""}`} style={{ background: t.bg, color: t.text, fontFamily: t.font }}>
      <div className="edt-store-banner"><img src="/tour/cds/banner.webp" alt="" width={320} height={133} /><span className="edt-store-acts"><i><Heart size={6} /></i><i><Share2 size={6} /></i><i><MessageCircle size={6} /></i></span></div>
      <img className="edt-store-logo" src="/tour/cds/logo.webp" alt="" width={44} height={44} />
      <p className="edt-store-name">Comercializadora DS</p>
      <p className="edt-store-meta" style={{ color: t.muted }}>Caracas, Venezuela · <b style={{ color: t.text }}>Abierto</b> 8:00 AM - 5:00 PM</p>
      <p className="edt-store-meta" style={{ color: t.muted }}>🧢 Gorras & mercadería al por mayor</p>
      <div className="edt-store-cats">
        <Search size={7} />
        {cats.map((c, i) => <span key={c} style={i === 0 ? { ...btnCss({ ...t, style: "solid" }, color), boxShadow: "none" } : { borderColor: t.border, borderRadius: t.shape }}>{c}</span>)}
      </div>
      <div className="edt-store-grid">
        {items.map(it => (
          <div key={it.name} className="edt-store-card" style={card(t)}>
            <img src={it.photo} alt="" width={120} height={120} />
            <p className="edt-store-pname">{it.name}</p>
            <p className="edt-store-price" style={{ color }}>${it.price}</p>
            <span className="edt-store-btn" style={btnCss(t, color)}><Eye size={6} /> Ver más</span>
          </div>
        ))}
      </div>
      <span className="edt-store-cart" style={btnCss({ ...t, style: "solid" }, color)}><ShoppingCart size={7} /> Ver Carrito (0)</span>
    </div>
  );
};

const nav = [
  { sec: "Básico", items: [["General", <Store size={11} key="i" />]] },
  { sec: "Estilo", items: [["Tema", <Sparkles size={11} key="i" />], ["Fuente y texto", <Type size={11} key="i" />]] },
  { sec: "Contenido", items: [["Productos", <ShoppingBag size={11} key="i" />], ["Categorías", <Tag size={11} key="i" />], ["Pie de página", <PanelBottom size={11} key="i" />]] },
  { sec: "Checkout", items: [["Pagos", <CreditCard size={11} key="i" />], ["Envío", <Truck size={11} key="i" />]] },
  { sec: "Adicionales", items: [["Ubicación y horario", <MapPin size={11} key="i" />], ["Redes y avisos", <Share2 size={11} key="i" />]] },
] as const;

const swatches = ["#3b82f6", "#6366f1", "#8b5cf6", "#22c55e", "#14b8a6", "#f97316", "#eab308", "#f472b6", "#ec4899", "#d946ef", "#a78bfa", "#c4b5fd", "#111827", "#6b7280", "#9a5b25", "#e0573f"];

export const EditorScene = () => (
  <div className="adm-window edt" aria-hidden="true" style={{ ["--adm-dur" as string]: `${EDITOR_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />
    <div className="adm-chrome"><span className="adm-dots"><i /><i /><i /></span><span className="adm-url">{DOMAIN}/admin/catalog/edit?seccion=tema</span></div>
    <div className="edt-app">
      <header className="edt-top">
        <ArrowLeft size={13} />
        <span><b>Editar catálogo</b><small>Los cambios se ven al instante en la vista previa</small></span>
        <span className="adm-btn is-soft edt-ml"><ExternalLink size={10} /> Ver catálogo</span>
        <span className="adm-btn is-primary" data-tap="save" style={anims(A.save, A.savePress)}><Save size={10} /> Guardar cambios</span>
      </header>
      <div className="edt-cols">
        <aside className="edt-nav">
          {nav.map(g => (
            <div key={g.sec}>
              <p>{g.sec}</p>
              {g.items.map(([label, icon]) => (
                <a key={label} data-tap={label === "Tema" ? "tema" : undefined} style={label === "General" ? A.navGeneral : label === "Tema" ? A.navTema : undefined}>{icon}{label}</a>
              ))}
            </div>
          ))}
          <span className="edt-back"><ArrowLeft size={11} /> Volver al inicio</span>
        </aside>

        <main className="edt-panel">
          {/* General */}
          <div className="edt-pane" style={A.general}>
            <h2>General</h2><small>Información básica de tu tienda, plantilla y dirección del catálogo.</small>
            <section className="edt-card"><h3><span className="edt-ico"><Store size={11} /></span> Identidad de la Marca</h3>
              <label>Nombre Comercial</label><span className="inv-field">Comercializadora DS</span>
              <label>Descripción del Catálogo</label><span className="inv-field edt-area">🧢 Gorras & mercadería al por mayor · 📍 Caracas, Venezuela 🇻🇪</span>
            </section>
            <section className="edt-card"><h3><span className="edt-ico"><ImageIcon size={11} /></span> Diseño de tu catálogo</h3>
              <div className="edt-brand"><span><small>Logo (opcional)</small><img src="/tour/cds/logo.webp" alt="" width={56} height={56} /></span><span><small>Banner (opcional)</small><img src="/tour/cds/banner.webp" alt="" width={200} height={84} /></span></div>
            </section>
          </div>

          {/* Tema */}
          <div className="edt-pane" style={A.tema}>
            <div style={A.panelScroll}>
              <h2>Tema</h2><small>Tema, colores, fondo y botones.</small>
              <section className="edt-card">
                <h3><span className="edt-ico is-v"><Sparkles size={11} /></span> Temas</h3>
                <div className="edt-themes">
                  {themes.map(t => (
                    <div key={t.id} className="edt-tile" data-tap={`th-${t.id}`}>
                      <div className={`edt-tile-prev ${t.pattern ? "is-grid" : ""}`} style={{ background: t.bg }}>
                        <i style={{ background: t.surface, borderColor: t.border }} />
                        <span style={{ color: t.text, fontFamily: t.font }}>Aa</span>
                        <em style={btnCss(t)}>Comprar</em>
                      </div>
                      <p>{t.name}</p>
                      <span className="edt-tile-sel" style={TILE_SEL[t.id]} />
                    </div>
                  ))}
                </div>
                <p className="adm-hint">Elegir un tema cambia colores, fondo, fuente y botones. Todo se puede ajustar después.</p>
              </section>
              <section className="edt-card">
                <h3><span className="edt-ico is-v"><LayoutGrid size={11} /></span> Color principal</h3>
                <div className="edt-swatches">
                  {swatches.map(c => (
                    <span key={c} data-tap={c === ACCENT.color ? "accent" : undefined} style={{ background: c }}>
                      {c === "#9a5b25" && <b className="edt-sw-on" style={A.accentOld} />}
                      {c === ACCENT.color && <b className="edt-sw-on" style={A.accentPick} />}
                    </span>
                  ))}
                </div>
                <p className="adm-hint">Se usa en botones, precios y la categoría seleccionada.</p>
              </section>
              <section className="edt-card">
                <h3><span className="edt-ico is-v"><ImageIcon size={11} /></span> Fondo</h3>
                <div className="edt-bgs">
                  {[["Color", "#fff"], ["Degradado", "linear-gradient(90deg,#c7d2fe,#fbcfe8)"], ["Desenfoque", "linear-gradient(90deg,#e0e7ff,#fce7f3)"], ["Patrón", "radial-gradient(#94a3b8 1px,transparent 1.5px) 0 0/6px 6px"], ["Imagen", "linear-gradient(90deg,#b8a07e,#7c6a52)"], ["Video", "linear-gradient(90deg,#38bdf8,#a855f7,#ec4899)"]].map(([n, bg]) => (
                    <span key={n}><i style={{ background: bg }} />{n}</span>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </main>

        <aside className="edt-preview">
          <div className="edt-seg"><span className="is-on"><Smartphone size={10} /> Móvil</span><span><Monitor size={10} /> Escritorio</span></div>
          <span className="edt-device">iPhone 17 Pro <ChevronDown size={9} /></span>
          <div className="edt-phone">
            <div className="edt-screen">
              <div style={A.scrollPhone}>
                <div className="adm-stack">
                  <div style={THEME_STYLES[0]}><StoreMini t={byId("claro")} /></div>
                  {picks.map(([id], i) => (
                    <div key={id} style={THEME_STYLES[i + 1]}>
                      {id === "arena"
                        ? <div className="adm-stack"><div style={A.accentOld}><StoreMini t={byId(id)} /></div><div style={A.accentPick}><StoreMini t={byId(id)} accent={ACCENT.color} /></div></div>
                        : <StoreMini t={byId(id)} />}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <span className="edt-island" />
          </div>
        </aside>
      </div>
    </div>

    <Sonner text="Catálogo actualizado correctamente" style={A.saved} />
    <SceneCursor taps={[
      { t: T.tema, at: "[data-tap=tema]", dx: -20 },
      ...picks.map(([id, t]) => ({ t, at: `[data-tap=th-${id}]` })),
      { t: ACCENT.t, at: "[data-tap=accent]" },
      { t: T.save, at: "[data-tap=save]" },
    ]} />
    <Veil />
  </div>
);
