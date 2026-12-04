import {
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  PanelRight,
  Plus,
  Search,
  Send,
  Smile,
  UserPlus,
  Volume2,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import { AdminFrame, Sonner, Typed, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Chat (/admin/chat): conectar canales (WhatsApp, Instagram, TikTok,
// Messenger) y atender todo desde una sola bandeja: llega un mensaje de
// Instagram, se responde con una respuesta rápida, se deja una nota interna
// (Susurro) y se guarda el cliente. Duración 20 s.

export const CHATS_MS = 20000;
export const chatsSteps = [
  { id: "conectar", label: "Conectar cuentas", from: 0 },
  { id: "bandeja", label: "Una sola bandeja", from: 18 },
  { id: "responder", label: "Respuestas rápidas", from: 31 },
  { id: "susurro", label: "Notas del equipo", from: 54 },
  { id: "cliente", label: "Guardar cliente", from: 68 },
] as const;

type Ch = "wa" | "ig" | "ms" | "tt";
const ChannelDot = ({ c }: { c: Ch }) => <span className={`cht-ch is-${c}`} />;

const Logo = ({ c, size = 22 }: { c: Ch; size?: number }) => (
  <span className={`cht-logo is-${c}`} style={{ width: size, height: size }}>
    {c === "wa" && <svg viewBox="0 0 24 24" fill="white" width={size * 0.6}><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.1.1.7-.1 1.3z" /></svg>}
    {c === "ig" && <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" width={size * 0.6}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="white" /></svg>}
    {c === "ms" && <svg viewBox="0 0 24 24" fill="white" width={size * 0.62}><path d="M12 2C6.5 2 2 6.1 2 11.2c0 2.9 1.4 5.5 3.7 7.2V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.5 0 10-4.1 10-9.2S17.5 2 12 2zm1 12.4l-2.6-2.7-5 2.7 5.5-5.8 2.6 2.7 4.9-2.7-5.4 5.8z" /></svg>}
    {c === "tt" && <svg viewBox="0 0 24 24" fill="white" width={size * 0.55}><path d="M16.6 5.8A4.3 4.3 0 0115.5 3h-3.1v12.4a2.6 2.6 0 11-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.7 5.7 0 104.9 5.7V9a7.3 7.3 0 004.3 1.4V7.3a4.3 4.3 0 01-3.2-1.5z" /></svg>}
  </span>
);

const T = { messenger: 8, open: 27, compose: 33, slash: 37.5, send: 42, susurro: 55, sendNote: 63, guardar: 70 };
const tl = timeline("cht");
const A = {
  connect: tl.show(0, 18, "none", 1),
  inbox: tl.show(18.5, 100, "translateY(6px)", 1.2),
  msBtn: anims(tl.press(T.messenger), tl.on(0, T.messenger + 0.8)),
  msOk: tl.show(T.messenger + 0.8, 100, "scale(.9)", 0.6),
  newChat: tl.grow(22, 23.5, "max-height", "60px"),
  newBadge: tl.on(22, T.open + 0.3),
  selBg: tl.frames([[0, "background:#ffffff"], [T.open, "background:#ffffff"], [T.open + 0.1, "background:#eef3ff"]], "linear"),
  convEmpty: tl.on(0, T.open + 0.4), conv: tl.show(T.open + 0.4, 100, "none", 0.8),
  panelEmpty: tl.on(0, T.open + 0.4), panel: tl.show(T.open + 0.4, 100, "none", 0.8),
  composeFocus: tl.focus(T.compose, T.send + 0.4),
  slash: tl.on(T.compose + 0.8, T.slash + 0.4),
  ph: tl.on(0, T.compose + 0.8),
  quick: tl.show(T.compose + 1, T.slash + 0.3, "translateY(6px)", 0.6),
  filled: tl.on(T.slash + 0.4, T.send + 0.3),
  sendPress: tl.press(T.send),
  out1: tl.grow(T.send + 0.3, T.send + 1.6, "max-height", "90px"),
  typing: tl.on(T.send + 3, T.send + 7.5),
  in2: tl.grow(T.send + 7.5, T.send + 8.8, "max-height", "50px"),
  order: tl.grow(T.send + 8, T.send + 9.5, "max-height", "40px"),
  noOrder: tl.on(0, T.send + 8),
  tabMsg: tl.frames([[0, "color:#3e7bfa;border-color:#3e7bfa"], [T.susurro, "color:#3e7bfa;border-color:#3e7bfa"], [T.susurro + 0.1, "color:#6b7280;border-color:transparent"]], "linear"),
  tabSus: tl.frames([[0, "color:#6b7280;border-color:transparent"], [T.susurro, "color:#6b7280;border-color:transparent"], [T.susurro + 0.1, "color:#b45309;border-color:#f59e0b"]], "linear"),
  box: tl.frames([[0, "background:#ffffff"], [T.susurro, "background:#ffffff"], [T.susurro + 0.1, "background:#fffbeb"], [T.sendNote + 0.3, "background:#fffbeb"]], "linear"),
  notePh: tl.on(T.susurro + 0.1, T.susurro + 1.5),
  noteType: tl.type(T.susurro + 1.5, T.sendNote - 1.5, 46),
  noteHide: tl.on(0, T.sendNote + 0.3),
  sendNotePress: tl.press(T.sendNote),
  note: tl.grow(T.sendNote + 0.3, T.sendNote + 1.6, "max-height", "60px"),
  guardarPress: tl.press(T.guardar),
  guardarA: tl.on(0, T.guardar + 0.4), guardarB: tl.on(T.guardar + 0.4),
  saved: tl.show(T.guardar + 0.5, 86, "translateY(-8px)", 0.8),
};

const chats: { n: string; c: Ch; t: string; m: string; u?: number }[] = [
  { n: "Carlos Méndez", c: "wa", t: "16:12", m: "Tú: Te paso los datos de la transfe…" },
  { n: "Tienda El Gallo", c: "wa", t: "15:40", m: "¿Tienen stock de Beniu?", u: 2 },
  { n: "Kevin Rodríguez", c: "ms", t: "14:05", m: "¡Gracias! Ya me llegó 🙌" },
  { n: "Variedades Rosita", c: "tt", t: "12:31", m: "¿Hacen envíos a Managua?", u: 1 },
  { n: "Juan Pérez", c: "wa", t: "Ayer", m: "Tú: Listo, sale mañana 🚚" },
  { n: "Marlon", c: "ig", t: "Ayer", m: "Me interesa la Cuerno Bravo" },
];

const Item = ({ n, c, t, m, u, style, tap }: { n: string; c: Ch; t: string; m: ReactNode; u?: ReactNode; style?: object; tap?: string }) => (
  <div className="cht-item" style={style} data-tap={tap}>
    <span className="cht-av">{n.split(" ").map(w => w[0]).slice(0, 2).join("")}<ChannelDot c={c} /></span>
    <span className="cht-item-txt"><b>{n}</b><small>{m}</small></span>
    <span className="cht-item-meta"><small>{t}</small>{u}</span>
  </div>
);

const QUICK = "¡Hola Valeria! 🙌 Sí, la tenemos en negro a C$215 la docena. Mira todo el catálogo y pide desde aquí: comercializadora-ds.catalogohoy.com";

export const ChatsScene = () => (
  <AdminFrame active="chat" url="/admin/chat" sideScroll={70} style={{ ["--adm-dur" as string]: `${CHATS_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />

    {/* Conectar canales */}
    <div className="adm-layer cht-connect" style={A.connect}>
      <h1>Conectar canales</h1>
      <p className="adm-sub-title">Conecta tus redes para recibir y responder todos los mensajes desde una sola bandeja.</p>
      <div className="cht-cards">
        {([["wa", "WhatsApp Business", "Recibe y responde los chats de tu número de empresa.", "Comercializadora DS"], ["ig", "Instagram", "Responde los mensajes directos de tu cuenta profesional.", "@comercializadorads"], ["tt", "TikTok", "Responde los mensajes directos de tu cuenta de empresa.", "@comercializadorads"]] as [Ch, string, string, string][]).map(([c, n, d, acc]) => (
          <div key={n} className="cht-card"><Logo c={c} size={26} /><b>{n}</b><small>{d}</small><span className="cht-ok"><CheckCircle2 size={12} /> {acc}</span><em>Desvincular</em></div>
        ))}
        <div className="cht-card">
          <Logo c="ms" size={26} /><b>Messenger</b><small>Responde los mensajes de Messenger de tu página de Facebook.</small>
          <span className="adm-stack">
            <span className="adm-btn is-primary cht-connect-btn" data-tap="messenger" style={A.msBtn}>Conectar <ArrowRight size={10} /></span>
            <span style={A.msOk}><span className="cht-ok"><CheckCircle2 size={12} /> Comercializadora DS</span><em>Desvincular</em></span>
          </span>
        </div>
      </div>
    </div>

    {/* Bandeja */}
    <div className="adm-layer cht-inbox" style={A.inbox}>
      <section className="cht-list">
        <p className="cht-list-head"><b>Chats</b><span className="cht-connect-mini"><Plus size={9} /> Conectar</span><MoreVertical size={11} /></p>
        <span className="cht-search"><Search size={10} /> Buscar un chat</span>
        <div style={{ ...A.newChat, overflow: "hidden" }}>
          <div style={A.selBg}>
            <Item n="Valeria Ruiz" c="ig" t="16:20" m="¿Tienen la Ranch Life en negro?" tap="valeria" u={<span className="cht-unread" style={A.newBadge}>2</span>} />
          </div>
        </div>
        {chats.map(c => <Item key={c.n} {...c} u={c.u ? <span className="cht-unread">{c.u}</span> : undefined} />)}
      </section>

      <section className="cht-conv">
        <div className="cht-empty" style={A.convEmpty}>Selecciona una conversación para comenzar</div>
        <div className="cht-conv-in" style={A.conv}>
          <p className="cht-conv-head"><span className="cht-av is-sm">VR<ChannelDot c="ig" /></span><b>Valeria Ruiz</b><small className="cht-via"><Logo c="ig" size={12} /> Instagram</small><Volume2 size={11} className="ml-auto" /><PanelRight size={11} /></p>
          <div className="cht-msgs">
            <p className="cht-day">Hoy</p>
            <div className="cht-in">Hola! 👋 ¿Tienen la Ranch Life en negro?<small>16:19</small></div>
            <div className="cht-in">¿Y cuánto sale la docena?<small>16:20</small></div>
            <div style={{ ...A.out1, overflow: "hidden" }} className="cht-wrap-out"><div className="cht-out">{QUICK}<small>16:21 <CheckCheck size={9} /></small></div></div>
            <div className="cht-typing" style={A.typing}><i /><i /><i /></div>
            <div style={{ ...A.in2, overflow: "hidden" }}><div className="cht-in">¡Perfecto! Ya hice el pedido por el catálogo 🙏<small>16:23</small></div></div>
            <div style={{ ...A.note, overflow: "hidden" }} className="cht-wrap-out"><div className="cht-note"><small>Nota interna · solo el equipo</small>Pedido #73 de Valeria por Instagram. Confirmar pago.</div></div>
          </div>
          <div className="cht-composer">
            <p className="cht-tabs"><span style={A.tabMsg}>Mensaje</span><span data-tap="susurro" style={A.tabSus}>Susurro</span></p>
            <div className="cht-box" data-tap="compose" style={anims(A.composeFocus, A.box)}>
              <span className="cht-quick" style={A.quick}>
                <small>Respuestas rápidas</small>
                <p data-tap="quick"><b>/catalogo</b> ¡Hola! Te comparto nuestro catálogo…</p>
                <p><b>/precios</b> Precios al mayor desde 12 piezas…</p>
                <p><b>/envios</b> Hacemos envíos a todo el país…</p>
              </span>
              <span className="adm-stack cht-box-txt">
                <span className="adm-ph" style={A.ph}>Escribe una respuesta...</span>
                <span style={A.slash}>/</span>
                <span style={A.filled}>{QUICK}</span>
                <span className="adm-ph" style={A.notePh}>Escribe una nota para el equipo…</span>
                <span style={A.noteHide}><Typed text="Pedido #73 de Valeria por Instagram. Confirmar pago." style={A.noteType} /></span>
              </span>
            </div>
            <p className="cht-tools"><Zap size={11} /><Smile size={11} /><Plus size={11} /><small>0 / 4096</small><span className="cht-send" data-tap="send" style={anims(A.sendPress, A.sendNotePress)}>Enviar <Send size={9} /></span></p>
          </div>
        </div>
      </section>

      <aside className="cht-panel">
        <div style={A.panelEmpty} />
        <div style={A.panel}>
          <p className="cht-panel-head"><span className="cht-av is-lg">V</span><b>Valeria Ruiz</b></p>
          <span className="cht-save adm-stack" data-tap="guardar" style={A.guardarPress}>
            <span style={A.guardarA}><UserPlus size={10} /> Guardar cliente <ChevronDown size={9} /></span>
            <span style={A.guardarB}><CheckCircle2 size={10} /> Cliente guardado</span>
          </span>
          <small className="cht-label">Estado</small><span className="cht-select">Sin estado <ChevronDown size={9} /></span>
          <small className="cht-label">Asignado a</small><span className="cht-select"><span className="adm-avatar">D</span> Daniel Soto (Tú) <ChevronDown size={9} /></span>
          <p className="cht-sec">Información básica <ChevronUp size={10} /></p>
          <small className="cht-label">Nombre</small><p className="cht-val">Valeria Ruiz</p>
          <small className="cht-label">Usuario</small><p className="cht-val">@valeria.ruiz</p>
          <small className="cht-label">Fecha de creación</small><p className="cht-val">04 dic 2026, 16:19</p>
          <p className="cht-sec">Órdenes <ChevronUp size={10} /></p>
          <span className="adm-stack">
            <p className="cht-val is-muted" style={A.noOrder}>Sin órdenes registradas.</p>
            <div style={{ ...A.order, overflow: "hidden" }}><p className="cht-order"><b>#73</b> Ranch Life (12) x2 <span>C$430</span></p></div>
          </span>
        </div>
      </aside>
    </div>

    <Sonner text="Cliente guardado" style={A.saved} />
    <SceneCursor taps={[
      { t: T.messenger, at: "[data-tap=messenger]" },
      { t: T.open, at: "[data-tap=valeria]" },
      { t: T.compose, at: "[data-tap=compose]", dx: -90 },
      { t: T.slash, at: "[data-tap=quick]", dx: -40 },
      { t: T.send, at: "[data-tap=send]" },
      { t: T.susurro, at: "[data-tap=susurro]" },
      { t: T.sendNote, at: "[data-tap=send]" },
      { t: T.guardar, at: "[data-tap=guardar]" },
    ]} />
    <Veil />
  </AdminFrame>
);
