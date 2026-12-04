import { Clock, Eye, Users } from "lucide-react";
import { AdminFrame, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Analíticas (/admin/analytics): visitas del catálogo (Hoy / Un mes / Un año),
// vistas de página, visitantes únicos, horas activas por día y hora, y las
// métricas de sesión (navegador, sistema, dispositivo, idioma).
// Duración 16 s.

export const ANALYTICS_MS = 16000;
export const analyticsSteps = [
  { id: "visitas", label: "Visitas del catálogo", from: 0 },
  { id: "anio", label: "Un año", from: 26 },
  { id: "horas", label: "Horas activas", from: 42 },
  { id: "sesion", label: "Métricas de sesión", from: 62 },
] as const;

const T = { hover: 16, year: 27 };
const tl = timeline("ana");
const A = {
  line: tl.frames([[0, "stroke-dashoffset:1000"], [3, "stroke-dashoffset:1000"], [11, "stroke-dashoffset:0"]], "ease-out"),
  area: tl.show(9, T.year + 0.3, "none", 2),
  month: tl.show(0, T.year + 0.3, "none", 0.6),
  year: tl.show(T.year + 0.3, 100, "none", 0.8),
  yLine: tl.frames([[0, "stroke-dashoffset:1000"], [T.year + 0.3, "stroke-dashoffset:1000"], [T.year + 6, "stroke-dashoffset:0"]], "ease-out"),
  tip: tl.show(T.hover, T.hover + 7, "translateY(4px)", 0.6),
  dot: tl.show(T.hover, T.hover + 7, "scale(0)", 0.4),
  segMes: tl.frames([[0, "background:#fff;color:#111"], [T.year, "background:#fff;color:#111"], [T.year + 0.1, "background:transparent;color:#6b7280"]], "linear"),
  segAnio: tl.frames([[0, "background:transparent;color:#6b7280"], [T.year, "background:transparent;color:#6b7280"], [T.year + 0.1, "background:#fff;color:#111"]], "linear"),
  yearPress: tl.press(T.year),
  k1: tl.on(0, T.year + 0.3), k2: tl.on(T.year + 0.3),
  scroll: tl.frames([[0, "transform:none"], [40, "transform:none"], [44, "transform:translateY(-250px)"], [60, "transform:translateY(-250px)"], [64, "transform:translateY(-470px)"], [93, "transform:translateY(-470px)"], [96, "transform:none"]]),
  heat: tl.show(43, 100, "none", 4),
};
const sessionBars = (start: number, vals: number[]) => vals.map((v, i) => tl.grow(start + i * 0.5, start + i * 0.5 + 3, "width", `${v}%`));
const sessions: { title: string; rows: [string, number][]; bars: ReturnType<typeof sessionBars> }[] = [
  { title: "Navegador", rows: [["Chrome", 58], ["Safari", 24], ["Instagram", 12], ["Facebook", 6]], bars: [] },
  { title: "Sistema operativo", rows: [["Android", 61], ["iOS", 31], ["Windows", 6], ["macOS", 2]], bars: [] },
  { title: "Dispositivo", rows: [["Móvil", 88], ["Escritorio", 10], ["Tablet", 2]], bars: [] },
  { title: "Idioma", rows: [["Español", 95], ["Inglés", 4], ["Portugués", 1]], bars: [] },
];
sessions.forEach((s, i) => { s.bars = sessionBars(64 + i * 1.2, s.rows.map(r => r[1])); });

const month = "M0,150 C20,140 40,120 60,128 S100,96 120,104 S160,70 180,84 S220,110 240,92 S280,52 300,64 S340,88 360,60 S400,30 420,46 S460,70 480,40 S520,24 540,34 S580,20 600,26";
const yearP = "M0,160 C40,150 70,140 100,142 S160,120 200,118 S260,110 300,96 S360,86 400,72 S460,58 500,44 S560,30 600,22";
// Actividad por día y hora (7 × 24), más fuerte a mediodía y en la noche.
const heat = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => {
  const v = Math.max(0, Math.sin(((h - 6) / 18) * Math.PI)) * 0.6 + (h >= 19 && h <= 22 ? 0.4 : 0) + (d >= 4 ? 0.15 : 0) - (h < 7 ? 0.5 : 0);
  return Math.max(0.04, Math.min(1, v + ((h * 7 + d * 13) % 5) * 0.03));
}));

export const AnalyticsScene = () => (
  <AdminFrame active="analiticas" url="/admin/analytics" style={{ ["--adm-dur" as string]: `${ANALYTICS_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />
    <div className="adm-layer ana">
      <div style={A.scroll}>
        <h1 className="ana-h1">Analíticas</h1>
        <p className="adm-sub-title">Monitorea las visitas y actividad de tu catálogo</p>
        <section className="ana-card ana-main">
          <p className="ana-title"><span><b>Visitas en tu catálogo</b><small>Clientes que ingresaron a ver tu catálogo público</small></span>
            <span className="ana-seg"><span>Hoy</span><span style={A.segMes}>Un mes</span><span data-tap="year" style={anims(A.segAnio, A.yearPress)}>Un año</span></span></p>
          <div className="ana-chart">
            <svg viewBox="0 0 600 170" preserveAspectRatio="none">
              {[30, 70, 110, 150].map(y => <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="#eef0f4" />)}
              <g style={A.month}>
                <path d={`${month} L600,170 L0,170 Z`} fill="#3e7bfa1f" style={A.area} />
                <path d={month} fill="none" stroke="#3e7bfa" strokeWidth="2.5" strokeDasharray="1000" style={A.line} />
              </g>
              <g style={A.year}>
                <path d={`${yearP} L600,170 L0,170 Z`} fill="#3e7bfa1f" />
                <path d={yearP} fill="none" stroke="#3e7bfa" strokeWidth="2.5" strokeDasharray="1000" style={A.yLine} />
              </g>
            </svg>
            <span className="ana-dot" data-tap="hover" style={A.dot} />
            <span className="ana-tip" style={A.tip}><b>28 nov</b> 642 visitas</span>
          </div>
          <p className="ana-axis"><span className="adm-stack" style={{ width: "100%" }}>
            <span style={A.k1}>{["4 nov", "9 nov", "14 nov", "19 nov", "24 nov", "29 nov", "4 dic"].map(d => <i key={d}>{d}</i>)}</span>
            <span style={A.k2}>{["dic", "feb", "abr", "jun", "ago", "oct", "dic"].map((d, i) => <i key={i}>{d}</i>)}</span>
          </span></p>
        </section>
        <div className="ana-kpis">
          <p><Eye size={13} /><small>Vistas de página</small><b className="adm-stack"><span style={A.k1}>12.480</span><span style={A.k2}>131.906</span></b></p>
          <p><Users size={13} /><small>Visitantes únicos</small><b className="adm-stack"><span style={A.k1}>3.215</span><span style={A.k2}>28.740</span></b></p>
          <p><Clock size={13} /><small>Hora con más visitas</small><b>8:00 p. m.</b></p>
        </div>
        <section className="ana-card" style={A.heat}>
          <p className="ana-title"><span><b>Horas activas</b><small>Actividad por día y hora · últimos 30 días</small></span></p>
          <div className="ana-heat">
            {heat.map((row, d) => (
              <p key={d}><small>{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"][d]}</small>{row.map((v, h) => <i key={h} style={{ background: `rgba(62,123,250,${v.toFixed(2)})` }} />)}</p>
            ))}
            <p className="ana-hours"><small /> {[0, 6, 12, 18, 23].map(h => <span key={h}>{h}h</span>)}</p>
          </div>
        </section>
        <p className="ana-sec"><b>Métricas de sesión</b><small>Propiedades técnicas de las visitas al catálogo público</small></p>
        <div className="ana-sessions">
          {sessions.map(s => (
            <section key={s.title} className="ana-card">
              <p className="ana-title"><b>{s.title}</b><small>30 días</small></p>
              {s.rows.map(([n, v], i) => (
                <div key={n} className="ana-bar"><p><span>{n}</span><span>{v}%</span></p><span className="rep-track"><i style={{ ...s.bars[i], background: "#3e7bfa" }} /></span></div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
    <SceneCursor taps={[
      { t: T.hover, at: "[data-tap=hover]", click: false },
      { t: T.year, at: "[data-tap=year]" },
    ]} />
    <Veil />
  </AdminFrame>
);
