import { Clock, History, Mail, MoreHorizontal, Send, ShieldCheck, UserPlus, Users } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { AdminFrame, Sonner, Typed, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Equipo (/admin/team): invitar a un miembro por correo y elegir qué puede
// hacer en cada módulo (MODULE_LABELS × ACTION_LABELS del panel). La
// invitación queda pendiente y todo se registra en el historial.
// Datos ficticios. Duración 16 s.

export const TEAM_MS = 16000;
export const teamSteps = [
  { id: "miembros", label: "Miembros", from: 0 },
  { id: "invitar", label: "Invitar por correo", from: 6 },
  { id: "permisos", label: "Permisos por módulo", from: 17 },
  { id: "historial", label: "Historial", from: 60 },
] as const;

const T = { invite: 6, email: 10, send: 42, hist: 62 };
const PICKS: [string, number, number[]][] = [
  // módulo, momento del clic, índices de acciones que se activan
  ["Órdenes", 18, [0, 1, 2, 3]],
  ["Chats", 23, [0, 1, 2]],
  ["Clientes", 28, [0, 1, 2]],
  ["Punto de venta", 32, [0]],
];
const modules: [string, string[]][] = [
  ["Catálogo", ["Ver", "Editar"]],
  ["Órdenes", ["Ver", "Crear", "Editar", "Eliminar"]],
  ["Clientes", ["Ver", "Crear", "Editar"]],
  ["Chats", ["Ver", "Usar", "Conectar canales"]],
  ["Analíticas", ["Ver"]],
  ["Tasas del día", ["Ver", "Editar"]],
  ["Productos", ["Ver", "Crear", "Editar", "Eliminar"]],
  ["Equipo", ["Ver", "Invitar", "Editar"]],
  ["Reportes", ["Ver", "Crear"]],
  ["Punto de venta", ["Usar"]],
  ["Instagram y Facebook", ["Ver", "Conectar canales"]],
  ["Asistente WhatsApp", ["Ver", "Editar"]],
  ["Gastos y facturas", ["Ver", "Crear", "Editar"]],
  ["Vendedores", ["Ver", "Crear", "Editar"]],
];
const TOTAL = modules.reduce((n, [, a]) => n + a.length, 0);
const PROD_VER = 37; // clic suelto en Productos · Ver

const tl = timeline("team");
const chipOn = (t: number) => tl.frames([[0, "background:#fff;color:#6b7280;border-color:#e5e7eb"], [t, "background:#fff;color:#6b7280;border-color:#e5e7eb"], [t + 0.4, "background:#eef2ff;color:#3e7bfa;border-color:#3e7bfa"]], "ease-out");
const pickOf = Object.fromEntries(PICKS.map(([m, t, idx]) => [m, { t, idx, chk: tl.on(t), press: tl.press(t) }]));
const chipStyles = modules.map(([m, acts]) => acts.map((_, i) => {
  const p = pickOf[m];
  if (p && p.idx.includes(i)) return chipOn(p.t + 0.1 * i);
  if (m === "Productos" && i === 0) return anims(chipOn(PROD_VER), tl.press(PROD_VER));
  return undefined;
}));
// Contador de permisos: 0 → … → 12
const counts: [number, number][] = [[0, 0]];
PICKS.forEach(([, t, idx]) => counts.push([t, counts[counts.length - 1][1] + idx.length]));
counts.push([PROD_VER, counts[counts.length - 1][1] + 1]);
const countAnims = counts.map(([t], i) => tl.on(t, counts[i + 1]?.[0] ?? 100));
const GIVEN = counts[counts.length - 1][1];

const A = {
  invitePress: tl.press(T.invite),
  dialog: tl.show(T.invite + 1, T.send + 1, "translateY(10px)", 1),
  emailFocus: tl.focus(T.email, T.email + 5),
  emailType: tl.type(T.email + 0.4, T.email + 4.4, 22), emailPh: tl.on(0, T.email + 0.4),
  sendPress: tl.press(T.send),
  sent: tl.show(T.send + 1, T.send + 10, "translateY(-8px)", 0.6),
  pending: tl.frames([[0, "max-height:0;opacity:0"], [T.send + 1.5, "max-height:0;opacity:0"], [T.send + 4, "max-height:60px;opacity:1"]], "ease-out"),
  pendingHi: tl.frames([[0, "background:#fff"], [T.send + 4, "background:#f5f8ff"], [T.send + 14, "background:#f5f8ff"], [T.send + 17, "background:#fff"]]),
  members: tl.on(0, T.hist + 0.5), history: tl.show(T.hist + 0.5, 100, "translateY(6px)", 0.8),
  tabM: tl.frames([[0, "color:#111;border-color:#3e7bfa"], [T.hist + 0.4, "color:#111;border-color:#3e7bfa"], [T.hist + 0.5, "color:#6b7280;border-color:transparent"]], "linear"),
  tabH: tl.frames([[0, "color:#6b7280;border-color:transparent"], [T.hist + 0.4, "color:#6b7280;border-color:transparent"], [T.hist + 0.5, "color:#111;border-color:#3e7bfa"]], "linear"),
  histPress: tl.press(T.hist),
  countA: tl.on(0, T.send + 2), countB: tl.on(T.send + 2),
};
const histRows = [0, 1, 2, 3].map(i => tl.show(T.hist + 1 + i * 0.8, 100, "translateY(5px)", 0.8));

const Member = ({ ini, name, mail, role, perms, color, extra, style }: { ini: string; name: ReactNode; mail: string; role: string; perms: string; color: string; extra?: ReactNode; style?: CSSProperties }) => (
  <div className="team-row" style={style}>
    <span className="team-ava" style={{ background: color }}>{ini}</span>
    <span className="team-who"><b>{name}</b><small>{mail} · {role}</small></span>
    {extra}
    <span className="team-perms"><ShieldCheck size={10} /> Permisos {perms}</span>
    <MoreHorizontal size={12} className="team-more" />
  </div>
);

export const TeamScene = () => (
  <AdminFrame active="equipo" url="/admin/team" style={{ ["--adm-dur" as string]: `${TEAM_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />
    <div className="adm-layer team">
      <div className="adm-head">
        <span><h1>Equipo</h1><small className="adm-sub-title"><span className="adm-stack team-inl"><span style={A.countA}>2 de 3 miembros activos</span><span style={A.countB}>2 de 3 miembros activos · 1 invitación pendiente</span></span></small></span>
        <span className="adm-btn is-primary" data-tap="invite" style={A.invitePress}><UserPlus size={11} /> Invitar miembro</span>
      </div>
      <p className="team-tabs"><span style={A.tabM}><Users size={10} /> Miembros</span><span data-tap="hist" style={anims(A.tabH, A.histPress)}><History size={10} /> Historial</span></p>
      <section className="team-card" style={A.members}>
        <Member ini="D" name={<>Daniel Soto <em>(tú)</em></>} mail="daniel@comercializadorads.com" role="Administrador" perms={`${TOTAL}/${TOTAL}`} color="#3e7bfa" />
        <Member ini="ML" name="María López" mail="maria.lopez@gmail.com" role="Miembro activo" perms={`14/${TOTAL}`} color="#10b981" />
        <div className="team-pending" style={anims(A.pending, A.pendingHi)}>
          <Member ini="J" name="jorge.ventas@gmail.com" mail="Invitado hace un momento" role="Vence en 7 días" perms={`${GIVEN}/${TOTAL}`} color="#a78bfa" extra={<span className="team-badge"><Clock size={9} /> Pendiente</span>} />
        </div>
      </section>
      <section className="team-card team-hist" style={A.history}>
        {[
          [<Send size={10} />, <>Invitaste a <b>jorge.ventas@gmail.com</b> con {GIVEN} permisos</>, "Hace un momento"],
          [<ShieldCheck size={10} />, <>Cambiaste los permisos de <b>María López</b>: Reportes · Ver, Crear</>, "Ayer, 18:12"],
          [<Users size={10} />, <><b>María López</b> aceptó la invitación</>, "28 nov, 09:40"],
          [<Mail size={10} />, <>Invitaste a <b>maria.lopez@gmail.com</b> con 12 permisos</>, "27 nov, 16:05"],
        ].map(([ico, txt, when], i) => (
          <p key={i} className="team-hrow" style={histRows[i]}><i>{ico}</i><span>{txt}</span><small>{when}</small></p>
        ))}
      </section>
    </div>

    {/* Invitar miembro */}
    <div className="adm-dialog-veil" style={A.dialog}>
      <div className="adm-dialog team-dlg">
        <p className="sel-dlg-h"><span className="sel-dlg-ico team-ico"><UserPlus size={13} /></span><span><b>Invitar miembro</b><small>Se enviará un email de invitación</small></span></p>
        <label>Correo electrónico</label>
        <span className="inv-field" data-tap="email" style={A.emailFocus}><Mail size={10} color="#9ca3af" /><Typed text="jorge.ventas@gmail.com" placeholder="correo@ejemplo.com" style={A.emailType} phStyle={A.emailPh} /></span>
        <p className="team-perm-h"><b>Permisos</b><small className="adm-stack">{countAnims.map((s, i) => <span key={i} style={s}>{counts[i][1]} de {TOTAL}</span>)}</small><span className="team-all">Seleccionar todos</span></p>
        <div className="team-mods">
          {modules.map(([m, acts], mi) => {
            const p = pickOf[m];
            return (
              <div key={m} className="team-mod">
                <p data-tap={p ? `m-${mi}` : undefined} style={p?.press}>
                  <span className="adm-stack"><span className="adm-chk" />{p && <span className="adm-chk is-on" style={p.chk}>✓</span>}</span>{m}
                </p>
                <span className="team-acts">{acts.map((a, ai) => <i key={a} data-tap={m === "Productos" && ai === 0 ? "prod" : undefined} style={chipStyles[mi][ai]}>{a}</i>)}</span>
              </div>
            );
          })}
        </div>
        <p className="sel-dlg-btns"><span className="adm-btn is-soft">Cancelar</span><span className="adm-btn is-primary team-send" data-tap="send" style={A.sendPress}><Send size={10} /> Enviar invitación</span></p>
      </div>
    </div>

    <Sonner text="Invitación enviada correctamente" style={A.sent} />
    <SceneCursor taps={[
      { t: T.invite, at: "[data-tap=invite]" },
      { t: T.email, at: "[data-tap=email]", dx: -70 },
      ...PICKS.map(([m, t]) => ({ t, at: `[data-tap=m-${modules.findIndex(x => x[0] === m)}]`, dx: -30 })),
      { t: PROD_VER, at: "[data-tap=prod]" },
      { t: T.send, at: "[data-tap=send]" },
      { t: T.hist, at: "[data-tap=hist]" },
    ]} />
    <Veil />
  </AdminFrame>
);
