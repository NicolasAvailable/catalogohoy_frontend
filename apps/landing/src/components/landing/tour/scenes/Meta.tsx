import { ArrowRight, Loader2, RefreshCw, ShieldCheck, Sparkles, SquareArrowOutUpRight, Store, Tag, TrendingUp, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { AdminFrame, Snap, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import * as S from "../snaps/meta";
import { hooks, timeline } from "../timeline";

// Instagram y Facebook (/admin/meta): la página real sin conectar y, al
// conectar, el estado conectado armado con la estructura y los estilos de
// meta-channel.html (catálogo publicado y Píxel + Conversions API).
// Duración 20 s.

export const META_MS = 20000;
export const metaSteps = [
  { id: "conectar", label: "Conectar con Meta", from: 0 },
  { id: "catalogo", label: "Publicar catálogo", from: 20 },
  { id: "pixel", label: "Píxel y Conversions API", from: 44 },
  { id: "crecer", label: "Vender más", from: 64 },
] as const;

const T = { connect: 8, connected: 14, publish: 24, synced: 34, pixel: 46, pixelOn: 50, grow: 66 };
const tl = timeline("meta");
const A = {
  connectPress: tl.press(T.connect),
  c0: tl.on(0, T.connect + 0.4), c1: tl.on(T.connect + 0.4),
  intro: tl.show(0, T.connected, "none", 1),
  page: tl.show(T.connected + 0.8, 100, "translateY(8px)", 1.2),
  pubPress: tl.press(T.publish),
  pubTxt: tl.on(0, T.publish + 0.4), pubLoad: tl.on(T.publish + 0.4),
  pubIntro: tl.on(0, T.publish + 2.5),
  syncing: tl.show(T.publish + 2.5, T.synced, "none", 0.6),
  synced: tl.show(T.synced, 100, "none", 0.8),
  dash: tl.on(T.publish + 2.5, T.synced), count: tl.on(T.synced),
  pxIntro: tl.on(0, T.pixelOn), pxPress: tl.press(T.pixel),
  pxTxt: tl.on(0, T.pixel + 0.4), pxLoad: tl.on(T.pixel + 0.4),
  pxOn: tl.show(T.pixelOn, 100, "translateY(4px)", 0.8),
  capi: tl.show(T.pixelOn + 2.5, 100, "scale(.9)", 0.8),
  growHi: tl.frames([[0, "border-color:#c3c3c3;box-shadow:0 1px 3px #0000001a"], [T.grow, "border-color:#c3c3c3;box-shadow:0 1px 3px #0000001a"], [T.grow + 0.6, "border-color:#a9c4ff;box-shadow:0 4px 6px -1px #0000001a,0 2px 4px -2px #0000001a"], [T.grow + 8, "border-color:#a9c4ff;box-shadow:0 4px 6px -1px #0000001a,0 2px 4px -2px #0000001a"], [T.grow + 8.6, "border-color:#c3c3c3;box-shadow:0 1px 3px #0000001a"]], "linear"),
};
const css = hooks(".meta-intro", { connect: A.connectPress, c0: A.c0, c1: A.c1 })
  + `.meta-real [data-stack]{display:inline-grid}.meta-real [data-stack]>*{grid-area:1/1}`;

type Anim = { animation?: string };
export type MetaAnims = Record<"page" | "pubPress" | "pubTxt" | "pubLoad" | "pubIntro" | "syncing" | "synced" | "pxIntro" | "pxPress" | "pxTxt" | "pxLoad" | "pxOn" | "capi" | "growHi", Anim>;

const Badge = ({ tone = "green", icon, children }: { tone?: "green" | "amber"; icon?: ReactNode; children: ReactNode }) => (
  <span className={`mc-badge is-${tone}`}>{icon}{children}</span>
);

/** Estado conectado de /admin/meta (también lo usa la versión para teléfono). */
export const MetaConnected = ({ a, className = "", wrapStyle }: { a: MetaAnims; className?: string; wrapStyle?: Anim }) => (
  <div className={`adm-layer-real mc-page ${className}`} style={a.page}>
    <div className="mc-wrap" style={wrapStyle}>
      <div className="mc-card mc-head">
        <div className="mc-logos">
          <span className="is-ig"><img src="/tour/icons/instagram.svg" alt="" /></span>
          <span className="is-fb"><img src="/tour/icons/facebook.svg" alt="" /></span>
        </div>
        <div className="mc-head-txt">
          <h1>Instagram y Facebook</h1>
          <p><span>Comercializadora DS</span><span className="mc-sep">·</span><small>Desconectar</small></p>
        </div>
        <span className="mc-badge is-green is-lg"><i className="mc-dot" />Conectado</span>
      </div>

      <div className="mc-grid2">
        <div className="mc-card mc-col">
          <div className="mc-title"><span className="mc-mini"><img src="/tour/icons/instagram.svg" alt="" /><img src="/tour/icons/facebook.svg" alt="" /></span><h2>Catálogo</h2></div>
          <div className="mc-stack">
            <div style={a.pubIntro}>
              <p className="mc-txt">Publicá tus productos como catálogo en Facebook e Instagram: se crea una sola vez y se mantiene sincronizado solo.</p>
              <span className="mc-btn" data-tap="publish" style={a.pubPress}>
                <span className="mc-stk"><span style={a.pubTxt}>Publicar catálogo</span><span style={a.pubLoad}><Loader2 size={13} className="adm-sonner-spin" /> Publicar catálogo</span></span>
              </span>
            </div>
            <div className="mc-col mc-fill" style={a.syncing}>
              <p className="mc-count"><b>—</b><span>productos sincronizados</span></p>
              <div><Badge tone="amber" icon={<RefreshCw size={10} className="adm-sonner-spin" />}>Sincronizando con Meta…</Badge></div>
            </div>
            <div className="mc-col mc-fill" style={a.synced}>
              <p className="mc-count"><b>128</b><span>productos sincronizados</span></p>
              <div className="mc-flex1">
                <Badge icon={<RefreshCw size={10} />}>Sincronización al día</Badge>
                <p className="mc-xs">Última sincronización: 04/12/26 10:52</p>
              </div>
              <p className="mc-foot"><span>Sincronizar ahora</span><span className="is-link">Ver en Meta <SquareArrowOutUpRight size={10} /></span></p>
            </div>
          </div>
        </div>

        <div className="mc-card mc-col">
          <div className="mc-title"><span className="mc-px"><TrendingUp size={11} /></span><h2>Píxel y Conversions API</h2></div>
          <div className="mc-stack">
            <div style={a.pxIntro}>
              <p className="mc-txt">Configurá el Píxel de Meta automáticamente: se crea en tu portfolio y el seguimiento de visitas, carritos y pedidos queda activo sin pegar IDs ni tokens.</p>
              <span className="mc-btn" data-tap="pixel" style={a.pxPress}>
                <span className="mc-stk"><span style={a.pxTxt}>Configurar Píxel automáticamente</span><span style={a.pxLoad}><Loader2 size={13} className="adm-sonner-spin" /> Configurar Píxel automáticamente</span></span>
              </span>
            </div>
            <div className="mc-col mc-fill" style={a.pxOn}>
              <div className="mc-badges">
                <Badge icon={<ShieldCheck size={10} />}>Píxel activo</Badge>
                <span style={a.capi}><Badge icon={<Zap size={10} />}>CAPI conectada</Badge></span>
              </div>
              <p className="mc-txt mc-flex1">Midiendo visitas, carritos y pedidos de tu catálogo, listo para tus campañas y públicos.</p>
              <p className="mc-foot mc-xs">ID · 1184552090713361</p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h2 className="mc-h2">Hacé crecer tus ventas</h2>
        <div className="mc-grid3">
          {([
            [<Tag size={13} />, "Etiquetá productos en tus posts", "Vinculá tu cuenta de Instagram al catálogo y activá las etiquetas de compra."],
            [<Sparkles size={13} />, "Lanzá anuncios dinámicos", "Usá tu catálogo en el Administrador de anuncios: cada persona ve el producto que le interesa."],
            [<Store size={13} />, "Mirá tu catálogo en Meta", "Revisá tus productos tal como los ve Meta, con precios y fotos al día."],
          ] as const).map(([ico, t, d], i) => (
            <div key={t} className="mc-card mc-grow" data-tap={i === 1 ? "ads" : undefined} style={i === 1 ? a.growHi : undefined}>
              <span className="mc-grow-ico">{ico}</span>
              <p className="mc-grow-t">{t} <ArrowRight size={11} /></p>
              <p className="mc-grow-d">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

export const MetaScene = () => (
  <AdminFrame active="meta" url="/admin/meta" real sideScroll={70} style={{ ["--adm-dur" as string]: `${META_MS}ms` }}>
    <style>{S.css}{tl.css()}{css}</style>
    <div className="meta-real">
      <Snap html={S.page} className="adm-layer-real meta-intro" style={A.intro} />

      {/* Conectado (meta-channel.html) */}
      <MetaConnected a={A} />
    </div>
    <SceneCursor taps={[
      { t: T.connect, at: ".meta-intro [data-a=connect]" },
      { t: T.publish, at: "[data-tap=publish]" },
      { t: T.pixel, at: "[data-tap=pixel]" },
      { t: T.grow, at: "[data-tap=ads]", click: false },
    ]} />
    <Veil />
  </AdminFrame>
);
