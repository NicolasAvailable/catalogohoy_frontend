import { CircleCheckBig, MessageCircle, Printer } from "lucide-react";
import { AdminFrame, Snap, Sonner, Veil } from "../AdminFrame";
import { SceneCursor } from "../SceneCursor";
import * as S from "../snaps/pos";
import { hooks, timeline } from "../timeline";

// Punto de venta (/pos), con las pantallas reales: buscar productos en el
// modal, sumarlos al carrito, cobrar en efectivo con vuelto y la confirmación
// "Venta cobrada" (armada con los estilos de venta.css). Duración 18 s.

export const POS_MS = 18000;
export const posSteps = [
  { id: "buscar", label: "Buscar productos", from: 0 },
  { id: "carrito", label: "Armar la venta", from: 12 },
  { id: "cobrar", label: "Cobrar", from: 29 },
  { id: "vuelto", label: "Efectivo y vuelto", from: 35 },
  { id: "listo", label: "Venta cobrada", from: 48 },
] as const;

const T = { search: 5, ranch: 13, ranch2: 17, cuerno: 21, close: 26, cobrar: 31, cash: 36, confirm: 46, nueva: 80 };
const tl = timeline("pos");
const add = (t: number) => t + 0.3;
const A = {
  searchPress: tl.press(T.search),
  add: tl.show(T.search + 1, T.close + 0.4, "none", 0.8),
  qbox: tl.focus(T.search + 1.2, T.close, "#1e43c0"),
  q: tl.type(T.search + 2.4, T.search + 5, 5), qph: tl.on(0, T.search + 2.4),
  pc1: tl.press(T.ranch), pc1b: tl.press(T.ranch2), pc3: tl.press(T.cuerno), close: tl.press(T.close),
  toast1: tl.show(add(T.ranch), T.cuerno - 0.4, "translateY(-8px)", 0.6),
  toast3: tl.show(add(T.cuerno), T.cuerno + 6, "translateY(-8px)", 0.6),
  cart: tl.on(add(T.ranch), T.nueva + 1),
  n1: tl.on(0, add(T.ranch2)), n2: tl.on(add(T.ranch2), add(T.cuerno)), n3: tl.on(add(T.cuerno)),
  qa: tl.on(0, add(T.ranch2)), qb: tl.on(add(T.ranch2)),
  row2: tl.frames([[0, "max-height:0;opacity:0"], [add(T.cuerno), "max-height:0;opacity:0"], [add(T.cuerno) + 1.5, "max-height:90px;opacity:1"]], "ease-out"),
  cobrarPress: tl.press(T.cobrar),
  pay: tl.show(T.cobrar + 1, T.confirm + 2.6, "none", 0.8),
  cashFocus: tl.focus(T.cash, T.confirm, "#1e43c0"),
  cashT: tl.type(T.cash + 0.6, T.cash + 3.4, 4),
  v0: tl.on(0, T.cash + 3.6), v1: tl.on(T.cash + 3.6),
  confirmPress: tl.press(T.confirm),
  c0: tl.on(0, T.confirm + 0.4), c1: tl.on(T.confirm + 0.4),
  ok: tl.show(T.confirm + 3, T.nueva + 1, "none", 0.8),
  okCard: tl.frames([[0, "transform:scale(.94)"], [T.confirm + 2.6, "transform:scale(.94)"], [T.confirm + 4, "transform:none"]], "cubic-bezier(.3,1.4,.5,1)"),
  check: tl.frames([[0, "transform:scale(0)"], [T.confirm + 3.4, "transform:scale(0)"], [T.confirm + 4.6, "transform:scale(1.15)"], [T.confirm + 5.2, "transform:none"]]),
  nuevaPress: tl.press(T.nueva),
};
const css = hooks(".pos-empty", { search: A.searchPress })
  + hooks(".pos-add", { qbox: A.qbox, q: A.q, qph: A.qph, pc1: { animation: `${A.pc1.animation}, ${A.pc1b.animation}` }, pc3: A.pc3, close: A.close })
  + hooks(".pos-cart", { n1: A.n1, n2: A.n2, n3: A.n3, q1a: A.qa, q1b: A.qb, t1a: A.qa, t1b: A.qb, row2: A.row2, cobrar: A.cobrarPress })
  + hooks(".pos-pay", { cash: A.cashFocus, cashT: A.cashT, v0: A.v0, v1: A.v1, confirm: A.confirmPress, c0: A.c0, c1: A.c1 })
  + `.pos [data-stack]{display:inline-grid}.pos [data-stack]>*{grid-area:1/1}.pos-cart [data-stack]{justify-items:inherit}`
  + `.pos-add>div,.pos-pay>div{position:absolute!important}`;

export const PosScene = () => (
  <AdminFrame active="pos" url="/pos" real bare style={{ ["--adm-dur" as string]: `${POS_MS}ms` }}>
    <style>{S.css}{tl.css()}{css}</style>
    <div className="pos">
      <Snap html={S.empty} className="adm-layer-real pos-empty" />
      <Snap html={S.cart} className="adm-layer-real pos-cart" style={A.cart} />
      <Snap html={S.add} className="adm-layer-real pos-add" style={A.add} />
      <Snap html={S.pay} className="adm-layer-real pos-pay" style={A.pay} />

      {/* Venta cobrada (estructura y estilos de venta.html / venta.css) */}
      <div className="adm-layer-real pos-ok" style={A.ok}>
        <div className="pos-ok-card" style={A.okCard}>
          <span className="pos-ok-check" style={A.check}><CircleCheckBig size={40} strokeWidth={2} /></span>
          <h3>Venta cobrada</h3>
          <p className="pos-ok-total">C$655,00</p>
          <p className="pos-ok-num">Comprobante #128</p>
          <p className="pos-ok-change"><span>Vuelto</span><strong>C$345,00</strong></p>
          <div className="pos-ok-actions">
            <span className="pos-btn is-outline"><Printer size={16} /> Imprimir recibo</span>
            <span className="pos-btn is-outline"><MessageCircle size={16} /> Enviar por WhatsApp</span>
            <span className="pos-btn is-blue" data-tap="nueva" style={A.nuevaPress}>Nueva venta</span>
          </div>
        </div>
      </div>
    </div>

    <Sonner text="Ranch Life (12) agregado" style={A.toast1} />
    <Sonner text="Cuerno Bravo (12) agregado" style={A.toast3} />
    <SceneCursor taps={[
      { t: T.search, at: ".pos-empty [data-a=search]", dx: -120 },
      { t: T.ranch, at: ".pos-add [data-a=pc1]" },
      { t: T.ranch2, at: ".pos-add [data-a=pc1]" },
      { t: T.cuerno, at: ".pos-add [data-a=pc3]" },
      { t: T.close, at: ".pos-add [data-a=close]" },
      { t: T.cobrar, at: ".pos-cart [data-a=cobrar]" },
      { t: T.cash, at: ".pos-pay [data-a=cash]", dx: -120 },
      { t: T.confirm, at: ".pos-pay [data-a=confirm]" },
      { t: T.nueva, at: "[data-tap=nueva]" },
    ]} />
    <Veil />
  </AdminFrame>
);
