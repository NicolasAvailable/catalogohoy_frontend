import { CircleCheckBig, MessageCircle, Printer } from "lucide-react";
import { Snap, Sonner } from "../AdminFrame";
import { MobileFrame } from "../MobileFrame";
import { SceneCursor } from "../SceneCursor";
import * as MChat from "../snaps/m_chat";
import * as MEditor from "../snaps/m_editor";
import * as MMeta from "../snaps/m_meta";
import * as MOrders from "../snaps/m_orders";
import * as MPos from "../snaps/m_pos";
import * as MProducts from "../snaps/m_products";
import * as MReports from "../snaps/m_reports";
import * as MAnalytics from "../snaps/m_analytics";
import * as MSellers from "../snaps/m_sellers";
import { hooks, timeline, type Anim } from "../timeline";
import { MetaConnected } from "./Meta";

// ─── Versiones para teléfono ─────────────────────────────────────────────────
// Las mismas funciones del carrusel, pero con las pantallas reales del panel
// en un teléfono (capturas en 390×844). Se muestran a quien entra desde el
// celular. Datos de Comercializadora DS o ficticios.

const both = (...xs: Anim[]): Anim => ({ animation: xs.map(x => x.animation).filter(Boolean).join(", ") });
const STACK = `[data-stack]{display:inline-grid}[data-stack]>*{grid-area:1/1}`;
const scrollTo = (tl: ReturnType<typeof timeline>, pts: [number, number][]) =>
  tl.frames(pts.map(([t, y]) => [t, y ? `transform:translateY(${-y}px)` : "transform:none"] as [number, string]));
const growIn = (tl: ReturnType<typeof timeline>, t: number, h = 200, until = 100) => tl.frames([
  [0, "max-height:0;opacity:0"], [t, "max-height:0;opacity:0"], [t + 2, `max-height:${h}px;opacity:1`],
  ...(until < 100 ? [[until, `max-height:${h}px;opacity:1`], [until + 1, "max-height:0;opacity:0"]] as [number, string][] : []),
], "ease-out");
const hiBg = (tl: ReturnType<typeof timeline>, t: number, d = 16) => tl.frames([[0, "background-color:transparent"], [t, "background-color:#eaf1ff"], [t + d, "background-color:#eaf1ff"], [t + d + 4, "background-color:transparent"]], "linear");

// ── Inventario ──────────────────────────────────────────────────────────────
export const M_PRODUCTS_MS = 12000;
export const mProductsSteps = [{ id: "lista", label: "Tu inventario", from: 0 }, { id: "nuevo", label: "Producto nuevo", from: 62 }] as const;
const tp = timeline("mpr");
const P = { scroll: scrollTo(tp, [[0, 0], [14, 0], [32, 190], [48, 190], [60, 0]]), crear: tp.press(64), add: growIn(tp, 68, 140), hi: hiBg(tp, 68, 18), f0: tp.on(0, 68), f1: tp.on(68), toast: tp.show(69, 92, "translateY(-8px)", 0.8) };
export const MobileProducts = () => (
  <MobileFrame dur={M_PRODUCTS_MS}>
    <style>{MProducts.css}{tp.css()}{hooks(".mpr", { scroll: P.scroll, crear: P.crear, new: both(P.add, P.hi), f0: P.f0, f1: P.f1 })}{`.mpr ${STACK}`}</style>
    <Snap html={MProducts.page} className="adm-layer-real mpr" />
    <Sonner text="Producto creado correctamente" style={P.toast} />
    <SceneCursor taps={[{ t: 64, at: ".mpr [data-a=crear]" }]} />
  </MobileFrame>
);

// ── Órdenes ─────────────────────────────────────────────────────────────────
export const M_ORDERS_MS = 13000;
export const mOrdersSteps = [{ id: "llega", label: "Llega una orden", from: 0 }, { id: "estado", label: "Cambiar estado", from: 34 }, { id: "todas", label: "Todas tus órdenes", from: 62 }] as const;
const to = timeline("mor");
const O = {
  add: growIn(to, 12, 420), hi: hiBg(to, 12, 40), pill: to.press(40), st0: to.on(0, 40.6), st1: to.on(40.6),
  toast: to.show(41.5, 58, "translateY(-8px)", 0.8), scroll: scrollTo(to, [[0, 0], [64, 0], [76, 400], [90, 400], [97, 0]]),
};
export const MobileOrders = () => (
  <MobileFrame dur={M_ORDERS_MS}>
    <style>{MOrders.css}{to.css()}{hooks(".mor", { new: both(O.add, O.hi), pill: O.pill, st0: O.st0, st1: O.st1, scroll: O.scroll })}{`.mor ${STACK}`}</style>
    <Snap html={MOrders.page} className="adm-layer-real mor" />
    <Sonner text="Estado actualizado correctamente" style={O.toast} />
    <SceneCursor taps={[{ t: 40, at: ".mor [data-a=pill]" }]} />
  </MobileFrame>
);

// ── Punto de venta ──────────────────────────────────────────────────────────
export const M_POS_MS = 14000;
export const mPosSteps = [{ id: "buscar", label: "Buscar productos", from: 0 }, { id: "carrito", label: "Armar la venta", from: 13 }, { id: "cobrar", label: "Venta cobrada", from: 44 }] as const;
const tpo = timeline("mpo");
const R = 88; // vuelve al carrito vacío
const V = {
  buscar: tpo.press(10),
  empty: tpo.kf(`0%,14.9%{opacity:1}15%,${R - 0.1}%{opacity:0}${R}%,100%{opacity:1}`),
  row1: growIn(tpo, 15, 90, R), row2: growIn(tpo, 31, 90, R),
  n0: tpo.kf(`0%,14.9%{opacity:1}15%,${R - 0.1}%{opacity:0}${R}%,100%{opacity:1}`),
  n1: tpo.kf(`0%,14.9%{opacity:0}15%,22.9%{opacity:1}23%,100%{opacity:0}`),
  n2: tpo.kf(`0%,22.9%{opacity:0}23%,30.9%{opacity:1}31%,100%{opacity:0}`),
  n3: tpo.kf(`0%,30.9%{opacity:0}31%,${R - 0.1}%{opacity:1}${R}%,100%{opacity:0}`),
  qa: tpo.kf(`0%,22.9%{opacity:1}23%,100%{opacity:0}`), qb: tpo.kf(`0%,22.9%{opacity:0}23%,100%{opacity:1}`),
  cobrar: both(tpo.frames([[0, "background-color:#cfd3da"], [14.9, "background-color:#cfd3da"], [15, "background-color:#1e43c0"], [R - 0.1, "background-color:#1e43c0"], [R, "background-color:#cfd3da"]], "linear"), tpo.press(44)),
  t1: tpo.show(15.5, 22.5, "translateY(-8px)", 0.6), t2: tpo.show(23.5, 30.5, "translateY(-8px)", 0.6), t3: tpo.show(31.5, 40, "translateY(-8px)", 0.6),
  ok: tpo.show(46, R, "none", 0.8),
  okCard: tpo.frames([[0, "transform:scale(.94)"], [45.6, "transform:scale(.94)"], [47, "transform:none"]], "cubic-bezier(.3,1.4,.5,1)"),
  check: tpo.frames([[0, "transform:scale(0)"], [46.4, "transform:scale(0)"], [47.6, "transform:scale(1.15)"], [48.2, "transform:none"]]),
  nueva: tpo.press(84),
};
export const MobilePos = () => (
  <MobileFrame dur={M_POS_MS}>
    <style>{MPos.css}{tpo.css()}{hooks(".mpo", { buscar: V.buscar, empty: V.empty, row1: V.row1, row2: V.row2, n0: V.n0, n1: V.n1, n2: V.n2, n3: V.n3, q1a: V.qa, q1b: V.qb, cobrar: V.cobrar })}{`.mpo ${STACK}`}</style>
    <Snap html={MPos.page} className="adm-layer-real mpo" />
    <div className="adm-layer-real pos-ok mob-pos-ok" style={V.ok}>
      <div className="pos-ok-card" style={V.okCard}>
        <span className="pos-ok-check" style={V.check}><CircleCheckBig size={40} strokeWidth={2} /></span>
        <h3>Venta cobrada</h3>
        <p className="pos-ok-total">C$655,00</p>
        <p className="pos-ok-num">Comprobante #128</p>
        <div className="pos-ok-actions">
          <span className="pos-btn is-outline"><Printer size={16} /> Imprimir recibo</span>
          <span className="pos-btn is-outline"><MessageCircle size={16} /> Enviar por WhatsApp</span>
          <span className="pos-btn is-blue" data-tap="nueva" style={V.nueva}>Nueva venta</span>
        </div>
      </div>
    </div>
    <Sonner text="Ranch Life (12) agregado" style={V.t1} />
    <Sonner text="Ranch Life (12) agregado" style={V.t2} />
    <Sonner text="Cuerno Bravo (12) agregado" style={V.t3} />
    <SceneCursor taps={[
      { t: 10, at: ".mpo [data-a=buscar]" },
      { t: 44, at: ".mpo [data-a=cobrar]" },
      { t: 84, at: "[data-tap=nueva]" },
    ]} />
  </MobileFrame>
);

// ── Editar catálogo ─────────────────────────────────────────────────────────
export const M_EDITOR_MS = 12000;
export const mEditorSteps = [{ id: "marca", label: "Tu marca", from: 0 }, { id: "diseno", label: "Diseño y plantilla", from: 20 }, { id: "guardar", label: "Guardar", from: 66 }] as const;
const te = timeline("med");
const E = { scroll: scrollTo(te, [[0, 0], [100, 0]]), guardar: te.press(70), toast: te.show(71, 92, "translateY(-8px)", 0.8) };
export const MobileEditor = () => (
  <MobileFrame dur={M_EDITOR_MS}>
    <style>{MEditor.css}{te.css()}{hooks(".med", { scroll: E.scroll, guardar: E.guardar })}{`.med .sx-ed_2l{display:inline-block}`}</style>
    <Snap html={MEditor.page} className="adm-layer-real med" />
    <Sonner text="Catálogo actualizado correctamente" style={E.toast} />
    <SceneCursor taps={[{ t: 70, at: ".med [data-a=guardar]" }]} />
  </MobileFrame>
);

// ── Chats ───────────────────────────────────────────────────────────────────
export const M_CHAT_MS = 14000;
export const mChatSteps = [{ id: "llega", label: "Llega un mensaje", from: 0 }, { id: "responder", label: "Responder", from: 18 }, { id: "susurro", label: "Notas del equipo", from: 44 }] as const;
const tc = timeline("mch");
const C = { arrive: 8, compose: 18, send: 36, note: 46, noteSend: 62 };
const H = {
  m5: growIn(tc, C.arrive, 120), m6: growIn(tc, C.send + 0.6, 160), m7: growIn(tc, C.noteSend + 0.6, 160),
  body: scrollTo(tc, [[0, 0], [C.noteSend + 0.6, 0], [C.noteSend + 2.6, 90]]),
  box: tc.frames([
    [0, "background-color:#fff;border-color:#c3c3c3"], [C.compose, "background-color:#fff;border-color:#c3c3c3"], [C.compose + 0.3, "background-color:#fff;border-color:#93b4fd"],
    [C.note, "background-color:#fff;border-color:#93b4fd"], [C.note + 0.4, "background-color:#fffbeb;border-color:#fcd34d"],
  ], "linear"),
  tabMsg: tc.frames([[0, "color:#2d63d1;border-bottom-color:#3e7bfa;font-weight:600"], [C.note, "color:#2d63d1;border-bottom-color:#3e7bfa;font-weight:600"], [C.note + 0.2, "color:#9ca3af;border-bottom-color:transparent;font-weight:400"]], "linear"),
  tabNote: both(tc.frames([[0, "color:#646464;border-bottom-color:transparent;font-weight:400"], [C.note, "color:#646464;border-bottom-color:transparent;font-weight:400"], [C.note + 0.2, "color:#d97706;border-bottom-color:#f59e0b;font-weight:600"]], "linear"), tc.press(C.note)),
  ph1: tc.kf(`0%,${C.compose + 0.79}%{opacity:1}${C.compose + 0.8}%,${C.send + 0.49}%{opacity:0}${C.send + 0.5}%,${C.note + 0.19}%{opacity:1}${C.note + 0.2}%,100%{opacity:0}`),
  ph2: tc.kf(`0%,${C.note + 0.19}%{opacity:0}${C.note + 0.2}%,${C.note + 1.99}%{opacity:1}${C.note + 2}%,${C.noteSend + 0.49}%{opacity:0}${C.noteSend + 0.5}%,100%{opacity:1}`),
  ty1: tc.kf(`0%,${C.compose + 0.8}%{clip-path:inset(0 100% 0 0);opacity:1}${C.compose + 12}%{clip-path:inset(0 0 0 0);opacity:1}${C.send + 0.4}%{opacity:1}${C.send + 0.5}%,100%{opacity:0;clip-path:inset(0 0 0 0)}`, "steps(48)"),
  ty2: tc.kf(`0%,${C.note + 2}%{clip-path:inset(0 100% 0 0);opacity:0}${C.note + 2.01}%{clip-path:inset(0 100% 0 0);opacity:1}${C.note + 10}%{clip-path:inset(0 0 0 0);opacity:1}${C.noteSend + 0.4}%{opacity:1}${C.noteSend + 0.5}%,100%{opacity:0;clip-path:inset(0 0 0 0)}`, "steps(40)"),
  send: both(tc.frames([
    [0, "opacity:.5;background-color:#3e7bfa"], [C.compose + 1, "opacity:.5;background-color:#3e7bfa"], [C.compose + 1.2, "opacity:1;background-color:#3e7bfa"],
    [C.send + 0.5, "opacity:1;background-color:#3e7bfa"], [C.send + 0.6, "opacity:.5;background-color:#3e7bfa"], [C.note + 2, "opacity:.5;background-color:#f59e0b"],
    [C.note + 2.2, "opacity:1;background-color:#f59e0b"], [C.noteSend + 0.5, "opacity:1;background-color:#f59e0b"], [C.noteSend + 0.6, "opacity:.5;background-color:#f59e0b"],
  ], "linear"), tc.press(C.send), tc.press(C.noteSend)),
};
export const MobileChat = () => (
  <MobileFrame dur={M_CHAT_MS}>
    <style>{MChat.css}{tc.css()}{hooks(".mch", H)}{`.mch ${STACK}.mch [data-a=fab]{display:none}`}</style>
    <Snap html={MChat.page} className="adm-layer-real mch" />
    <SceneCursor taps={[
      { t: C.compose, at: ".mch [data-a=input]", dx: -80 },
      { t: C.send, at: ".mch [data-a=send]" },
      { t: C.note, at: ".mch [data-a=tabNote]" },
      { t: C.noteSend, at: ".mch [data-a=send]" },
    ]} />
  </MobileFrame>
);

// ── Instagram y Facebook ────────────────────────────────────────────────────
export const M_META_MS = 15000;
export const mMetaSteps = [{ id: "conectar", label: "Conectar con Meta", from: 0 }, { id: "catalogo", label: "Publicar catálogo", from: 24 }, { id: "pixel", label: "Píxel y Conversions API", from: 48 }, { id: "crecer", label: "Vender más", from: 72 }] as const;
const tm = timeline("mme");
const MT = { connect: 10, connected: 17, publish: 28, synced: 38, scroll1: 46, pixel: 54, pixelOn: 58, scroll2: 70 };
const MA = {
  connect: tm.press(MT.connect), c0: tm.on(0, MT.connect + 0.4), c1: tm.on(MT.connect + 0.4),
  intro: tm.show(0, 100, "none", 1),
  page: tm.show(MT.connected + 0.8, 100, "translateY(8px)", 1.2),
  pubPress: tm.press(MT.publish), pubTxt: tm.on(0, MT.publish + 0.4), pubLoad: tm.on(MT.publish + 0.4),
  pubIntro: tm.on(0, MT.publish + 2.5), syncing: tm.show(MT.publish + 2.5, MT.synced, "none", 0.6), synced: tm.show(MT.synced, 100, "none", 0.8),
  pxIntro: tm.on(0, MT.pixelOn), pxPress: tm.press(MT.pixel), pxTxt: tm.on(0, MT.pixel + 0.4), pxLoad: tm.on(MT.pixel + 0.4),
  pxOn: tm.show(MT.pixelOn, 100, "translateY(4px)", 0.8), capi: tm.show(MT.pixelOn + 2.5, 100, "scale(.9)", 0.8),
  growHi: tm.frames([[0, "border-color:#c3c3c3"], [78, "border-color:#c3c3c3"], [79, "border-color:#a9c4ff"]], "linear"),
  wrap: scrollTo(tm, [[0, 0], [MT.scroll1, 0], [MT.scroll1 + 3, 290], [MT.scroll2, 290], [MT.scroll2 + 4, 400]]),
};
export const MobileMeta = () => (
  <MobileFrame dur={M_META_MS}>
    <style>{MMeta.css}{tm.css()}{hooks(".mme-intro", { connect: MA.connect, c0: MA.c0, c1: MA.c1 })}{`.mme-intro ${STACK}`}</style>
    <Snap html={MMeta.page} className="adm-layer-real mme-intro" style={MA.intro} />
    <MetaConnected a={MA} className="is-mobile" wrapStyle={MA.wrap} />
    <SceneCursor taps={[
      { t: MT.connect, at: ".mme-intro [data-a=connect]" },
      { t: MT.publish, at: "[data-tap=publish]" },
      { t: MT.pixel, at: "[data-tap=pixel]" },
    ]} />
  </MobileFrame>
);

// ── Reportes ────────────────────────────────────────────────────────────────
export const M_REPORTS_MS = 11000;
export const mReportsSteps = [{ id: "plantillas", label: "Tus plantillas", from: 0 }, { id: "generar", label: "Generar ahora", from: 18 }, { id: "historial", label: "Historial", from: 56 }] as const;
const tr = timeline("mre");
const RE = { generar: tr.press(22), add: growIn(tr, 24, 90), hi: hiBg(tr, 24, 22), q0: tr.on(0, 24), q1: tr.on(24), toast: tr.show(25, 44, "translateY(-8px)", 0.8), scroll: scrollTo(tr, [[0, 0], [56, 0], [68, 300], [88, 300], [96, 0]]) };
export const MobileReports = () => (
  <MobileFrame dur={M_REPORTS_MS}>
    <style>{MReports.css}{tr.css()}{hooks(".mre", { generar: RE.generar, new: both(RE.add, RE.hi), q0: RE.q0, q1: RE.q1, scroll: RE.scroll })}{`.mre ${STACK}`}</style>
    <Snap html={MReports.page} className="adm-layer-real mre" />
    <Sonner text="Reporte generado correctamente" style={RE.toast} />
    <SceneCursor taps={[{ t: 22, at: ".mre [data-a=generar]" }]} />
  </MobileFrame>
);

// ── Analíticas ──────────────────────────────────────────────────────────────
export const M_ANALYTICS_MS = 10000;
export const mAnalyticsSteps = [{ id: "visitas", label: "Visitas", from: 0 }, { id: "horas", label: "Horas activas", from: 40 }] as const;
const ta = timeline("man");
const AN = { scroll: scrollTo(ta, [[0, 0], [18, 0], [36, 420], [58, 420], [74, 700], [92, 700], [98, 0]]) };
export const MobileAnalytics = () => (
  <MobileFrame dur={M_ANALYTICS_MS}>
    <style>{MAnalytics.css}{ta.css()}{hooks(".man", AN)}</style>
    <Snap html={MAnalytics.page} className="adm-layer-real man" />
  </MobileFrame>
);

// ── Vendedores ──────────────────────────────────────────────────────────────
export const M_SELLERS_MS = 9000;
export const mSellersSteps = [{ id: "resumen", label: "Comisiones del mes", from: 0 }, { id: "link", label: "Su propio link", from: 40 }] as const;
const ts = timeline("mse");
const SE = { scroll: scrollTo(ts, [[0, 0], [30, 0], [46, 260], [86, 260], [95, 0]]) };
export const MobileSellers = () => (
  <MobileFrame dur={M_SELLERS_MS}>
    <style>{MSellers.css}{ts.css()}{hooks(".mse", SE)}</style>
    <Snap html={MSellers.page} className="adm-layer-real mse" />
  </MobileFrame>
);
