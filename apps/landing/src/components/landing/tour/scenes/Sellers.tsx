import { ChevronDown, ChevronLeft, ChevronRight, Copy, Handshake, Info, Pencil, PlusCircle, Trash2, UserPlus } from "lucide-react";
import type { CSSProperties } from "react";
import { AdminFrame, DOMAIN, Sonner, Typed, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Vendedores (/admin/sellers): cada vendedor tiene su link del catálogo
// (/v/<slug>) y gana comisión por sus ventas completadas. La escena agrega un
// vendedor, copia su link y abre las órdenes de otro con su comisión.
// Datos ficticios. Duración 18 s.

export const SELLERS_MS = 18000;
export const sellersSteps = [
  { id: "resumen", label: "Comisiones del mes", from: 0 },
  { id: "agregar", label: "Agregar vendedor", from: 6 },
  { id: "link", label: "Su propio link", from: 34 },
  { id: "ordenes", label: "Órdenes y comisión", from: 52 },
] as const;

const T = { add: 6, name: 10, wa: 17, pct: 23, save: 29, copy: 40, orders: 54 };
const tl = timeline("sel");
const A = {
  addPress: tl.press(T.add),
  dialog: tl.show(T.add + 1, T.save + 1, "translateY(10px)", 1),
  nameFocus: tl.focus(T.name, T.name + 5),
  nameType: tl.type(T.name + 0.4, T.name + 3.6, 12), namePh: tl.on(0, T.name + 0.4),
  slugType: tl.type(T.name + 2.2, T.name + 3.6, 4), slugPh: tl.on(0, T.name + 2.2),
  waFocus: tl.focus(T.wa, T.wa + 5),
  waType: tl.type(T.wa + 0.4, T.wa + 4, 15), waPh: tl.on(0, T.wa + 0.4),
  pctFocus: tl.focus(T.pct, T.pct + 4),
  pctA: tl.on(0, T.pct + 1), pctB: tl.on(T.pct + 1),
  savePress: tl.press(T.save),
  card: tl.frames([[0, "opacity:0;transform:scale(.94)"], [T.save + 1.6, "opacity:0;transform:scale(.94)"], [T.save + 3, "opacity:1;transform:none"]], "ease-out"),
  cardHi: tl.frames([[0, "box-shadow:0 0 0 0 #3e7bfa00"], [T.save + 3, "box-shadow:0 0 0 3px #3e7bfa40"], [T.save + 12, "box-shadow:0 0 0 3px #3e7bfa40"], [T.save + 15, "box-shadow:0 0 0 0 #3e7bfa00"]], "ease-out"),
  countA: tl.on(0, T.save + 2), countB: tl.on(T.save + 2),
  copyPress: tl.press(T.copy),
  copied: tl.show(T.copy + 0.6, T.copy + 9, "translateY(-8px)", 0.6),
  ordersPress: tl.press(T.orders),
  table: tl.frames([[0, "max-height:0;opacity:0"], [T.orders + 0.5, "max-height:0;opacity:0"], [T.orders + 3, "max-height:220px;opacity:1"]], "ease-out"),
  chevron: tl.frames([[0, "transform:none"], [T.orders + 0.4, "transform:none"], [T.orders + 1, "transform:rotate(180deg)"]]),
  scroll: tl.frames([[0, "transform:none"], [T.orders + 2, "transform:none"], [T.orders + 5, "transform:translateY(-230px)"], [93, "transform:translateY(-230px)"], [96, "transform:none"]]),
};
const rowIn = [0, 1, 2, 3].map(i => tl.show(T.orders + 2 + i * 0.7, 100, "translateY(4px)", 0.8));

const stats: [string, string, string][] = [
  ["Ventas de vendedores", "C$14.260", "22 órdenes completadas"],
  ["Comisiones del mes", "C$1.318", "3 vendedores"],
  ["Pagado", "C$760", "Comisiones ya entregadas"],
  ["Por pagar", "C$558", "Pendiente con tus vendedores"],
];

const Seller = ({ name, slug, pct, sales, done, open, com, paid, due, tap, copyTap, style }: {
  name: string; slug: string; pct: number; sales: string; done: number; open: number; com: string; paid: string; due: string;
  tap?: string; copyTap?: boolean; style?: CSSProperties;
}) => (
  <section className="sel-card" style={style}>
    <p className="sel-who"><span className="sel-ava">{name.split(" ").map(w => w[0]).join("")}</span><span><b>{name}</b><small>{pct}% de comisión</small></span><em>Activo</em></p>
    <p className="sel-link" data-tap={copyTap ? "copy" : undefined} style={copyTap ? A.copyPress : undefined}><span>{DOMAIN.replace("comercializadora-ds", "…")}/v/<b>{slug}</b></span><Copy size={10} /></p>
    <div className="sel-nums">
      <p><small>Ventas</small><b>{sales}</b><em>{done} completadas · {open} abiertas</em></p>
      <p><small>Comisión</small><b>{com}</b></p>
      <p><small>Pagado</small><b>{paid}</b></p>
      <p><small>Por pagar</small><b className="is-due">{due}</b></p>
    </div>
    <p className="sel-acts">
      <span className="adm-btn is-soft"><Pencil size={9} /> Editar</span>
      <span className="adm-btn is-soft is-red"><Trash2 size={9} /> Eliminar</span>
      <span className="adm-btn is-soft sel-more" data-tap={tap} style={tap ? A.ordersPress : undefined}>Ver órdenes <ChevronDown size={10} style={tap ? A.chevron : undefined} /></span>
    </p>
  </section>
);

const orders: [string, string, string, string, string, string, boolean][] = [
  ["#73", "3 dic", "María González", "Completada", "C$1.240", "C$124", false],
  ["#70", "1 dic", "José Ramírez", "Completada", "C$2.180", "C$218", false],
  ["#66", "28 nov", "Ferretería El Sol", "Completada", "C$1.600", "C$160", true],
  ["#61", "25 nov", "Karla Duarte", "Completada", "C$1.020", "C$102", true],
];

export const SellersScene = () => (
  <AdminFrame active="vendedores" url="/admin/sellers" style={{ ["--adm-dur" as string]: `${SELLERS_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />
    <div className="adm-layer sel">
      <div style={A.scroll}>
        <div className="adm-head">
          <span><h1>Vendedores</h1><small className="adm-sub-title">Dale a cada vendedor su propio link del catálogo y calcula su comisión por cada venta</small></span>
          <span className="sel-quota"><span className="adm-stack"><span style={A.countA}>2</span><span style={A.countB}>3</span></span> de 10 · Avanzado</span>
          <span className="adm-btn is-primary" data-tap="add" style={A.addPress}><PlusCircle size={11} /> Agregar vendedor</span>
        </div>
        <p className="sel-month"><i><ChevronLeft size={11} /></i><b>Diciembre de 2026</b><i><ChevronRight size={11} /></i></p>
        <div className="sel-stats">{stats.map(([l, v, s]) => <p key={l}><small>{l}</small><b>{v}</b><em>{s}</em></p>)}</div>
        <p className="sel-note"><Info size={10} /> La comisión se calcula sobre el subtotal sin envío y solo cuenta en órdenes completadas. Las canceladas no suman.</p>
        <div className="sel-grid">
          <Seller name="Carlos Méndez" slug="carlos" pct={10} sales="C$8.420" done={14} open={3} com="C$842" paid="C$480" due="C$362" tap="orders" />
          <Seller name="Ana Rivas" slug="ana" pct={8} sales="C$5.840" done={8} open={1} com="C$467" paid="C$280" due="C$187" />
          <Seller name="Luis Herrera" slug="luis" pct={12} sales="C$0" done={0} open={0} com="C$0" paid="C$0" due="C$0" copyTap style={anims(A.card, A.cardHi)} />
          <section className="sel-orders" style={A.table}>
            <p className="sel-th"><span>Orden</span><span>Fecha</span><span>Cliente</span><span>Estado</span><span>Subtotal</span><span>Comisión</span><span>Pago</span></p>
            {orders.map(([o, f, c, e, s, cm, paid], i) => (
              <p key={o} className="sel-tr" style={rowIn[i]}><span>{o}</span><span>{f}</span><span>{c}</span><span><em className="sel-st">{e}</em></span><span>{s}</span><span><b>{cm}</b></span><span><em className={paid ? "sel-paid" : "sel-due"}>{paid ? "Pagada" : "Por pagar"}</em></span></p>
            ))}
          </section>
        </div>
      </div>
    </div>

    {/* Agregar vendedor */}
    <div className="adm-dialog-veil" style={A.dialog}>
      <div className="adm-dialog sel-dlg">
        <p className="sel-dlg-h"><span className="sel-dlg-ico"><UserPlus size={13} /></span><span><b>Agregar vendedor</b><small>Tendrá su propio link del catálogo y ganará comisión por sus ventas</small></span></p>
        <label>Nombre</label>
        <span className="inv-field" data-tap="name" style={A.nameFocus}><Typed text="Luis Herrera" placeholder="Ej: Juan Pérez" style={A.nameType} phStyle={A.namePh} /></span>
        <label>Link del vendedor</label>
        <span className="inv-field"><Typed text="luis" placeholder="juan" style={A.slugType} phStyle={A.slugPh} /></span>
        <small className="sel-url">{DOMAIN}/v/<b><Typed text="luis" placeholder="juan" style={A.slugType} phStyle={A.slugPh} /></b></small>
        <label>WhatsApp <em>(recomendado)</em></label>
        <span className="inv-field" data-tap="wa" style={A.waFocus}><Typed text="+58 412 5550142" placeholder="+58 414 1234567" style={A.waType} phStyle={A.waPh} /></span>
        <small className="adm-hint">Los pedidos hechos desde su link llegan a este WhatsApp.</small>
        <div className="inv-grid2">
          <span><label>Comisión (%)</label><span className="inv-field" data-tap="pct" style={A.pctFocus}><span className="adm-stack"><span style={A.pctA}>10</span><span style={A.pctB}>12</span></span></span></span>
          <span><label>Correo <em>(opcional)</em></label><span className="inv-field"><span className="adm-ph">luis@correo.com</span></span></span>
        </div>
        <p className="sel-active"><span className="adm-toggle is-on" /> Activo</p>
        <p className="sel-dlg-btns"><span className="adm-btn is-soft">Cancelar</span><span className="adm-btn is-primary" data-tap="save" style={A.savePress}><Handshake size={10} /> Guardar vendedor</span></p>
      </div>
    </div>

    <Sonner text="Link copiado" style={A.copied} />
    <SceneCursor taps={[
      { t: T.add, at: "[data-tap=add]" },
      { t: T.name, at: "[data-tap=name]", dx: -60 },
      { t: T.wa, at: "[data-tap=wa]", dx: -60 },
      { t: T.pct, at: "[data-tap=pct]", dx: -40 },
      { t: T.save, at: "[data-tap=save]" },
      { t: T.copy, at: "[data-tap=copy]", dx: 70 },
      { t: T.orders, at: "[data-tap=orders]" },
    ]} />
    <Veil />
  </AdminFrame>
);
