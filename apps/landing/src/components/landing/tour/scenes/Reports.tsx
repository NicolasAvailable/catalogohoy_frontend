import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  PlusCircle,
  Repeat,
  Share2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AdminFrame, P, Sonner, Typed, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Reportes (/admin/reports): crear un reporte (título, periodo, qué incluir,
// guardarlo como plantilla), generarlo y recorrerlo: ventas, comparación con
// el periodo anterior, ganancia, métodos de pago y mejores días. Métricas y
// periodos son los de METRIC_OPTIONS y DATE_RANGE_PRESETS. Duración 20 s.

export const REPORTS_MS = 20000;
export const reportsSteps = [
  { id: "lista", label: "Reportes", from: 0 },
  { id: "crear", label: "Crear reporte", from: 7 },
  { id: "generar", label: "Generar", from: 27 },
  { id: "ventas", label: "Ventas y ganancia", from: 33 },
  { id: "detalle", label: "Pagos y mejores días", from: 55 },
] as const;

const T = { create: 6, title: 11, period: 17, template: 22, gen: 27 };
const tl = timeline("rep");
const A = {
  list: tl.show(0, T.create + 1, "none", 1),
  createPress: tl.press(T.create),
  form: tl.show(T.create + 1.2, T.gen + 1.4, "translateY(8px)", 1),
  titleFocus: tl.focus(T.title, T.title + 4),
  titleType: tl.type(T.title + 0.5, T.title + 3.5, 28), titlePh: tl.on(0, T.title + 0.5),
  p30: tl.frames([[0, "background:#3e7bfa;color:#fff;border-color:#3e7bfa"], [T.period, "background:#3e7bfa;color:#fff;border-color:#3e7bfa"], [T.period + 0.1, "background:#fff;color:#374151;border-color:#dfe2e8"]], "linear"),
  pMes: tl.frames([[0, "background:#fff;color:#374151;border-color:#dfe2e8"], [T.period, "background:#fff;color:#374151;border-color:#dfe2e8"], [T.period + 0.1, "background:#3e7bfa;color:#fff;border-color:#3e7bfa"]], "linear"),
  periodPress: tl.press(T.period),
  dA: tl.on(0, T.period + 0.1), dB: tl.on(T.period + 0.1),
  tpl: tl.frames([[0, "background:#d1d5db"], [T.template, "background:#d1d5db"], [T.template + 0.1, "background:#3e7bfa"]], "linear"),
  tplKnob: tl.frames([[0, "left:2px"], [T.template, "left:2px"], [T.template + 0.6, "left:13px"]]),
  genPress: tl.press(T.gen),
  genLoad: tl.show(T.gen + 0.5, T.gen + 3.4, "translateY(-8px)", 0.6),
  genDone: tl.show(T.gen + 3.5, T.gen + 12, "none", 0.4),
  report: tl.show(T.gen + 1.6, 100, "translateY(8px)", 1.2),
  scroll: tl.frames([[0, "transform:none"], [44, "transform:none"], [48, "transform:translateY(-300px)"], [62, "transform:translateY(-300px)"], [66, "transform:translateY(-610px)"], [92, "transform:translateY(-610px)"], [95, "transform:none"]]),
  line: tl.frames([[0, "stroke-dashoffset:900"], [T.gen + 3, "stroke-dashoffset:900"], [T.gen + 10, "stroke-dashoffset:0"]], "ease-out"),
  area: tl.show(T.gen + 9, 100, "none", 2),
};
const bars = (from: number, vals: number[], prop: "width" | "height") => vals.map((v, i) => tl.grow(from + i * 0.6, from + i * 0.6 + 2.5, prop, `${v}%`));
const payBars = bars(50, [100, 62, 35], "width");
const dayBars = bars(67, [46, 38, 55, 61, 100, 84, 30], "height");
const kpi = [["Total de pedidos", "48"], ["Ventas", "C$18.450"], ["Ganancia estimada", "C$7.120"], ["Ticket promedio", "C$384"]];

const metrics = ["Órdenes", "Ventas", "Comparación con el periodo anterior", "Ganancia estimada", "Productos más vendidos", "Mejores clientes", "Clientes nuevos vs. recurrentes", "Métodos de pago", "Canales de venta", "Entregas", "Descuentos", "Mejores días de la semana"];

const chart = "M0,120 C30,112 50,96 80,100 S130,70 160,78 S210,40 240,52 S290,64 320,44 S370,20 400,30 S450,50 480,26 S530,14 560,18";

export const ReportsScene = () => (
  <AdminFrame active="reportes" url="/admin/reports" style={{ ["--adm-dur" as string]: `${REPORTS_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />

    {/* Lista */}
    <div className="adm-layer rep-wrap" style={A.list}>
      <div className="adm-head"><h1>Reportes <span className="rep-quota">0 / 30 este mes</span></h1><span className="adm-btn is-primary" data-tap="create" style={A.createPress}><PlusCircle size={11} /> Crear reporte</span></div>
      <p className="rep-sec">Plantillas</p><p className="adm-hint">Genera de nuevo el mismo reporte con datos actualizados. Los anteriores se guardan.</p>
      <div className="rep-tpl"><p><Repeat size={10} /> <b>Reporte de ventas</b><Trash2 size={9} className="ml-auto" /></p><small>Mes pasado · 3 reportes</small><small>Último: 1 nov 2026</small><span className="adm-btn is-primary"><Sparkles size={9} /> Generar ahora</span></div>
      <div className="rep-table">
        <p className="rep-th"><span>Título</span><span>Periodo</span><span>Generado</span><span>Acciones</span></p>
        {[["Reporte de ventas", "1 oct 2026 — 31 oct 2026", "1 nov 2026, 08:00", true], ["Reporte del catálogo", "17 sept 2026 — 16 oct 2026", "16 oct 2026, 21:48", false], ["Reporte de ventas", "1 sept 2026 — 30 sept 2026", "1 oct 2026, 08:00", true], ["Temporada de fiestas", "1 dic 2025 — 31 dic 2025", "2 ene 2026, 10:12", false]].map(([t, p, g, tpl], i) => (
          <p key={i} className="rep-tr"><span><FileText size={10} /> {t}{tpl && <em>Plantilla</em>}</span><span>{p}</span><span>{g}</span><span className="rep-acts"><i><Share2 size={9} /></i><i className="is-red"><Trash2 size={9} /></i></span></p>
        ))}
      </div>
    </div>

    {/* Nuevo reporte */}
    <div className="adm-layer rep-wrap" style={A.form}>
      <div className="adm-head"><span className="adm-btn is-soft"><ArrowLeft size={10} /> Volver</span><h1 style={{ marginLeft: 8 }}>Nuevo reporte</h1><span className="adm-btn is-primary" data-tap="gen" style={A.genPress}><Sparkles size={10} /> Generar reporte</span></div>
      <section className="inv-card">
        <h3>Información básica</h3>
        <label>Título</label>
        <span className="inv-field" data-tap="title" style={A.titleFocus}><Typed text="Ventas de noviembre · mayoreo" placeholder="Reporte mensual del catálogo" style={A.titleType} phStyle={A.titlePh} /></span>
      </section>
      <section className="inv-card">
        <h3>Periodo</h3>
        <div className="rep-presets">
          {["Últimos 7 días", "Últimos 30 días", "Últimos 90 días", "Semana pasada", "Mes pasado", "Este mes", "Personalizado"].map(p => (
            <span key={p} data-tap={p === "Mes pasado" ? "mes" : undefined} style={p === "Últimos 30 días" ? A.p30 : p === "Mes pasado" ? anims(A.pMes, A.periodPress) : undefined}>{p}</span>
          ))}
        </div>
        <div className="inv-grid2">
          <span><label>Desde</label><span className="inv-field"><CalendarDays size={10} /> <span className="adm-stack"><span style={A.dA}>4 nov 2026</span><span style={A.dB}>1 nov 2026</span></span></span></span>
          <span><label>Hasta</label><span className="inv-field"><CalendarDays size={10} /> <span className="adm-stack"><span style={A.dA}>4 dic 2026</span><span style={A.dB}>30 nov 2026</span></span></span></span>
        </div>
      </section>
      <section className="inv-card">
        <h3>¿Qué incluir?</h3>
        <p className="adm-hint">Seleccioná las métricas que querés que aparezcan en este reporte.</p>
        <div className="rep-metrics">{metrics.map(m => <span key={m}><span className="adm-chk is-on">✓</span>{m}</span>)}</div>
      </section>
      <section className="inv-card">
        <div className="inv-row-toggle"><h3>Plantilla · Guardar como plantilla</h3><span className="adm-toggle rep-toggle" data-tap="tpl" style={A.tpl}><b style={A.tplKnob} /></span></div>
        <p className="adm-hint">Después lo generas de nuevo con un clic y datos actualizados (por ejemplo, cada mes). Los reportes anteriores se guardan.</p>
      </section>
    </div>

    {/* Reporte generado */}
    <div className="adm-layer rep-wrap rep-view" style={A.report}>
      <div className="adm-head"><h1>Ventas de noviembre · mayoreo</h1><span className="rep-icon"><ArrowLeft size={10} /></span><span className="rep-icon"><Share2 size={10} /></span><span className="adm-btn is-soft"><ExternalLink size={10} /> Abrir público</span><span className="adm-btn is-primary"><Download size={10} /> Descargar</span></div>
      <div className="rep-viewport">
        <div className="rep-doc" style={A.scroll}>
          <p className="rep-doc-head"><img src="/tour/cds/logo.webp" alt="" width={30} height={30} /><span><b>Ventas de noviembre · mayoreo</b><small>Comercializadora DS</small></span><span className="rep-period"><CalendarDays size={10} /> 1 nov 2026 — 30 nov 2026<small>Generado 4 dic 2026, 16:40</small></span></p>
          <div className="rep-kpis">{kpi.map(([l, v]) => <p key={l}><small>{l}</small><b>{v}</b></p>)}</div>
          <section className="rep-card">
            <p className="rep-card-title">Evolución de ventas <small>Total C$18.450</small></p>
            <svg viewBox="0 0 560 140" className="rep-chart" preserveAspectRatio="none">
              {[20, 55, 90, 125].map(y => <line key={y} x1="0" x2="560" y1={y} y2={y} stroke="#eef0f4" />)}
              <path d={`${chart} L560,140 L0,140 Z`} fill="#6366f11a" style={A.area} />
              <path d={chart} fill="none" stroke="#6366f1" strokeWidth="2.5" strokeDasharray="900" style={A.line} />
            </svg>
            <p className="rep-axis">{["1 nov", "6 nov", "11 nov", "16 nov", "21 nov", "26 nov", "30 nov"].map(d => <span key={d}>{d}</span>)}</p>
          </section>
          <section className="rep-card">
            <p className="rep-card-title">Comparación con el periodo anterior <small>1 oct 2026 – 31 oct 2026</small></p>
            <div className="rep-cmp">{[["Ventas", "C$18.450", "Antes: C$14.980", "▲ 23,2%"], ["Órdenes", "48", "Antes: 41", "▲ 17,1%"], ["Ticket promedio", "C$384", "Antes: C$365", "▲ 5,2%"]].map(([l, v, b, d]) => <p key={l}><small>{l}</small><b>{v}</b><small>{b}</small><em>{d}</em></p>)}</div>
          </section>
          <section className="rep-card">
            <p className="rep-card-title">Ganancia estimada <small>Sin órdenes canceladas · usa el costo actual de cada producto</small></p>
            <div className="rep-profit"><p><small>Ventas de productos</small><b>C$18.450</b></p><p><small>Costo de productos</small><b>C$11.330</b></p><p className="is-green"><small>Ganancia</small><b>C$7.120</b></p></div>
          </section>
          <section className="rep-card">
            <p className="rep-card-title">Métodos de pago <small>3 métodos usados</small></p>
            {[["Transferencia", "C$11.420"], ["Efectivo", "C$5.180"], ["Pago móvil", "C$1.850"]].map(([n, v], i) => (
              <div key={n} className="rep-pay"><p><span><i />{n}</span><b>{v}</b></p><span className="rep-track"><i style={payBars[i]} /></span></div>
            ))}
          </section>
          <section className="rep-card">
            <p className="rep-card-title">Productos más vendidos</p>
            {[[P(1), "Ranch Life (12)", "64 u.", "C$6.880"], [P(3), "Cuerno Bravo (12)", "38 u.", "C$4.275"], [P(5), "Fit Placa Premium", "22 u.", "C$3.850"]].map(([ph, n, u, v]) => (
              <p key={n} className="rep-top"><img src={ph} alt="" width={26} height={26} /><span>{n}</span><small>{u}</small><b>{v}</b></p>
            ))}
          </section>
          <section className="rep-card">
            <p className="rep-card-title">Ventas por día de la semana</p>
            <div className="rep-days">{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d, i) => <span key={d}><span className="rep-col"><i style={dayBars[i]} className={i === 4 ? "is-top" : ""} /></span><small>{d}</small></span>)}</div>
          </section>
        </div>
      </div>
    </div>

    <Sonner loading text="Generando reporte…" style={A.genLoad} />
    <Sonner text="Reporte generado" style={A.genDone} />
    <SceneCursor taps={[
      { t: T.create, at: "[data-tap=create]" },
      { t: T.title, at: "[data-tap=title]", dx: -80 },
      { t: T.period, at: "[data-tap=mes]" },
      { t: T.template, at: "[data-tap=tpl]" },
      { t: T.gen, at: "[data-tap=gen]" },
    ]} />
    <Veil />
  </AdminFrame>
);
