import { AdminFrame, Snap, Sonner, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import * as S from "../snaps/chat";
import { hooks, timeline } from "../timeline";

// Chats (/admin/chat), con las pantallas reales: se conecta Messenger en
// "Conectar canales" y después la bandeja única: llega un mensaje, se
// responde, se deja una nota interna (Susurro) y se guarda el cliente.
// Conversaciones ficticias. Duración 20 s.

export const CHATS_MS = 20000;
export const chatsSteps = [
  { id: "conectar", label: "Conectar cuentas", from: 0 },
  { id: "bandeja", label: "Una sola bandeja", from: 17 },
  { id: "responder", label: "Responder", from: 28 },
  { id: "susurro", label: "Notas del equipo", from: 50 },
  { id: "cliente", label: "Guardar cliente", from: 70 },
] as const;

const T = { messenger: 6, inbox: 17, arrive: 23, compose: 29, send: 42, note: 51, noteSend: 63, save: 73 };
const tl = timeline("cht");
const grow = (t: number) => tl.frames([[0, "max-height:0;opacity:0"], [t, "max-height:0;opacity:0"], [t + 1.8, "max-height:160px;opacity:1"]], "ease-out");
const A = {
  connect: tl.show(0, T.inbox, "none", 1),
  inbox: tl.show(T.inbox + 0.6, 100, "none", 1),
  msBtn: tl.frames([[0, "opacity:1;transform:none"], [T.messenger - 0.4, "opacity:1;transform:none"], [T.messenger + 0.3, "opacity:1;transform:scale(.94)"], [T.messenger + 0.9, "opacity:0;transform:scale(.94)"]]),
  msOk: tl.show(T.messenger + 1, 100, "scale(.9)", 0.6),
  pv0: tl.on(0, T.arrive), pv1: tl.on(T.arrive, T.send + 0.6), pv2: tl.on(T.send + 0.6),
  m5: grow(T.arrive), m6: grow(T.send + 0.6), m7: grow(T.noteSend + 0.6),
  box: tl.frames([
    [0, "background:#fff;border-color:#c3c3c3;box-shadow:none"], [T.compose, "background:#fff;border-color:#c3c3c3;box-shadow:none"],
    [T.compose + 0.3, "background:#fff;border-color:#93b4fd;box-shadow:0 0 0 3px #dbe7ff"], [T.note, "background:#fff;border-color:#93b4fd;box-shadow:0 0 0 3px #dbe7ff"],
    [T.note + 0.4, "background:#fffbeb;border-color:#fcd34d;box-shadow:0 0 0 3px #fef3c7"], [T.save, "background:#fffbeb;border-color:#fcd34d;box-shadow:0 0 0 3px #fef3c7"],
    [T.save + 0.5, "background:#fffbeb;border-color:#fcd34d;box-shadow:none"],
  ], "linear"),
  tabMsg: tl.frames([[0, "color:#2d63d1;border-bottom-color:#3e7bfa;font-weight:600"], [T.note, "color:#2d63d1;border-bottom-color:#3e7bfa;font-weight:600"], [T.note + 0.2, "color:#9ca3af;border-bottom-color:transparent;font-weight:400"]], "linear"),
  tabNote: tl.frames([[0, "color:#646464;border-bottom-color:transparent;font-weight:400"], [T.note, "color:#646464;border-bottom-color:transparent;font-weight:400"], [T.note + 0.2, "color:#d97706;border-bottom-color:#f59e0b;font-weight:600"]], "linear"),
  tabNotePress: tl.press(T.note),
  ph1: tl.kf(`0%,${T.compose + 0.79}%{opacity:1}${T.compose + 0.8}%,${T.send + 0.49}%{opacity:0}${T.send + 0.5}%,${T.note + 0.19}%{opacity:1}${T.note + 0.2}%,100%{opacity:0}`),
  ph2: tl.kf(`0%,${T.note + 0.19}%{opacity:0}${T.note + 0.2}%,${T.note + 1.99}%{opacity:1}${T.note + 2}%,${T.noteSend + 0.49}%{opacity:0}${T.noteSend + 0.5}%,100%{opacity:1}`),
  ty1: tl.kf(`0%,${T.compose + 0.8}%{clip-path:inset(0 100% 0 0);opacity:1}${T.compose + 9}%{clip-path:inset(0 0 0 0);opacity:1}${T.send + 0.4}%{opacity:1}${T.send + 0.5}%,100%{opacity:0;clip-path:inset(0 0 0 0)}`, "steps(48)"),
  ty2: tl.kf(`0%,${T.note + 2}%{clip-path:inset(0 100% 0 0);opacity:0}${T.note + 2.01}%{clip-path:inset(0 100% 0 0);opacity:1}${T.note + 8}%{clip-path:inset(0 0 0 0);opacity:1}${T.noteSend + 0.4}%{opacity:1}${T.noteSend + 0.5}%,100%{opacity:0;clip-path:inset(0 0 0 0)}`, "steps(40)"),
  send: tl.frames([
    [0, "opacity:.5;background:#3e7bfa"], [T.compose + 1, "opacity:.5;background:#3e7bfa"], [T.compose + 1.2, "opacity:1;background:#3e7bfa"],
    [T.send + 0.5, "opacity:1;background:#3e7bfa"], [T.send + 0.6, "opacity:.5;background:#3e7bfa"], [T.note + 2, "opacity:.5;background:#f59e0b"],
    [T.note + 2.2, "opacity:1;background:#f59e0b"], [T.noteSend + 0.5, "opacity:1;background:#f59e0b"], [T.noteSend + 0.6, "opacity:.5;background:#f59e0b"],
  ], "linear"),
  sendPress: tl.press(T.send), sendPress2: tl.press(T.noteSend),
  savePress: tl.press(T.save),
  saved: tl.show(T.save + 1, T.save + 12, "translateY(-8px)", 0.6),
};
const both = (...xs: { animation?: string }[]) => ({ animation: xs.map(x => x.animation).join(", ") });
const css = hooks(".cht-connect-real", { msBtn: A.msBtn, msOk: A.msOk })
  + hooks(".cht-inbox", {
    pv0: A.pv0, pv1: A.pv1, pv2: A.pv2, m5: A.m5, m6: A.m6, m7: A.m7, box: A.box, tabMsg: A.tabMsg, tabNote: both(A.tabNote, A.tabNotePress),
    ph1: A.ph1, ph2: A.ph2, ty1: A.ty1, ty2: A.ty2, send: both(A.send, A.sendPress, A.sendPress2), save: A.savePress,
  })
  + `.cht-real [data-stack]{display:inline-grid}.cht-real [data-stack]>*{grid-area:1/1}`;

export const ChatsScene = () => (
  <AdminFrame active="chat" url="/admin/chat" real sideScroll={90} style={{ ["--adm-dur" as string]: `${CHATS_MS}ms` }}>
    <style>{S.css}{tl.css()}{css}</style>
    <div className="cht-real">
      <Snap html={S.connect} className="adm-layer-real cht-connect-real" style={A.connect} />
      <Snap html={S.inbox} className="adm-layer-real cht-inbox" style={A.inbox} />
    </div>
    <Sonner text="Cliente guardado" style={A.saved} />
    <SceneCursor taps={[
      { t: T.messenger, at: ".cht-connect-real [data-a=msBtn]" },
      { t: T.compose, at: ".cht-inbox [data-a=input]", dx: -150 },
      { t: T.send, at: ".cht-inbox [data-a=send]" },
      { t: T.note, at: ".cht-inbox [data-a=tabNote]" },
      { t: T.noteSend, at: ".cht-inbox [data-a=send]" },
      { t: T.save, at: ".cht-inbox [data-a=save]" },
    ]} />
    <Veil />
  </AdminFrame>
);
