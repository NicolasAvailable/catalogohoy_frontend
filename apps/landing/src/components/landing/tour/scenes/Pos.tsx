import {
  Banknote,
  BarChart3,
  Bell,
  Building2,
  Check,
  CircleDollarSign,
  CreditCard,
  FileText,
  HelpCircle,
  LogOut,
  MessageCircle,
  Minus,
  Percent,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  ScanBarcode,
  Search,
  Settings,
  ShoppingCart,
  Smartphone,
  StickyNote,
  Tag,
  Truck,
  User,
  Wallet,
} from "lucide-react";
import { DOMAIN, P, Typed, Veil } from "../AdminFrame";
import "../admin-tour.css";
import "../scenes.css";
import { SceneCursor } from "../SceneCursor";
import { anims, timeline } from "../timeline";

// Punto de venta (/pos): buscar productos, sumarlos al carrito, cobrar en
// efectivo con vuelto y cerrar la venta. Textos de la vista real "venta".
// Duración 18 s.

export const POS_MS = 18000;
export const posSteps = [
  { id: "buscar", label: "Buscar productos", from: 0 },
  { id: "carrito", label: "Armar la venta", from: 14 },
  { id: "cobrar", label: "Cobrar", from: 34 },
  { id: "vuelto", label: "Efectivo y vuelto", from: 41 },
  { id: "listo", label: "Venta cobrada", from: 56 },
] as const;

const T = { search: 7, ranch: 16, cuerno: 22, plus: 28, cobrar: 35, efectivo: 42, recibido: 47, confirm: 54, nueva: 78 };
const tl = timeline("pos");
const A = {
  searchFocus: tl.focus(T.search, 14, "#3341b8"),
  searchType: tl.type(T.search + 0.6, T.search + 3, 5), searchPh: tl.on(0, T.search + 0.6),
  actions: tl.show(0, T.search + 3.4, "none", 0.6),
  results: tl.show(T.search + 3.6, 100, "translateY(6px)", 1),
  ranchPress: tl.press(T.ranch), cuernoPress: tl.press(T.cuerno),
  empty: tl.show(0, T.ranch + 0.3, "none", 0.5),
  item1: tl.grow(T.ranch + 0.3, T.ranch + 1.8, "max-height", "60px"),
  item2: tl.grow(T.cuerno + 0.3, T.cuerno + 1.8, "max-height", "60px"),
  q1a: tl.on(0, T.plus + 0.3), q1b: tl.on(T.plus + 0.3),
  plusPress: tl.press(T.plus),
  // Totales: 0 → 215 → 440 → 655
  tot0: tl.on(0, T.ranch + 0.3), tot1: tl.on(T.ranch + 0.3, T.cuerno + 0.3), tot2: tl.on(T.cuerno + 0.3, T.plus + 0.3), tot3: tl.on(T.plus + 0.3),
  cobrarBtn: tl.frames([[0, "background:#c7cbd6"], [T.ranch + 0.2, "background:#c7cbd6"], [T.ranch + 0.3, "background:#3341b8"]], "linear"),
  cobrarPress: tl.press(T.cobrar),
  modal: tl.frames([[0, "opacity:0;visibility:hidden"], [T.cobrar + 0.4, "opacity:0;visibility:visible"], [T.cobrar + 1.4, "opacity:1;visibility:visible"], [T.nueva + 0.4, "opacity:1;visibility:visible"], [T.nueva + 1.4, "opacity:0;visibility:hidden"]], "ease-out"),
  pay: tl.show(T.cobrar + 0.4, T.confirm + 2.5, "scale(.96)", 1, "scale(.98)"),
  efe: tl.frames([[0, "border-color:#e5e7eb;background:#fff"], [T.efectivo, "border-color:#e5e7eb;background:#fff"], [T.efectivo + 0.1, "border-color:#3341b8;background:#eef0fb"]], "linear"),
  cash: tl.grow(T.efectivo + 0.3, T.efectivo + 2, "max-height", "120px"),
  recFocus: tl.focus(T.recibido, T.recibido + 3, "#3341b8"),
  recType: tl.type(T.recibido + 0.5, T.recibido + 2.2, 5), recPh: tl.on(0, T.recibido + 0.5),
  vuelto0: tl.on(0, T.recibido + 2.2), vuelto1: tl.on(T.recibido + 2.2),
  confirmPress: tl.press(T.confirm),
  confirmTxt: tl.on(0, T.confirm + 0.3), confirmLoad: tl.on(T.confirm + 0.3),
  done: tl.show(T.confirm + 2.6, 100, "scale(.96)", 1),
  check: tl.frames([[0, "transform:scale(0)"], [T.confirm + 2.8, "transform:scale(0)"], [T.confirm + 4, "transform:scale(1.15)"], [T.confirm + 4.6, "transform:scale(1)"]]),
  nuevaPress: tl.press(T.nueva),
  cartOut: tl.frames([[0, "opacity:1"], [T.nueva + 0.6, "opacity:1"], [T.nueva + 1.2, "opacity:0"]], "linear"),
};

const results = [
  { id: "ranch", name: "Ranch Life (12)", price: "C$215,00", stock: "∞", photo: P(1) },
  { id: "gamu", name: "Gamu Ranch (12)", price: "C$195,00", stock: "∞", photo: P(2) },
  { id: "cuerno", name: "Cuerno Bravo (12)", price: "C$225,00", stock: "36", photo: P(3) },
  { id: "beniu", name: "Beniu (12)", price: "C$195,00", stock: "24", photo: P(4) },
  { id: "fit", name: "Fit Placa Premium", price: "C$350,00", stock: "60", photo: P(5) },
  { id: "factory", name: "Factory SnapBack", price: "C$185,00", stock: "∞", photo: P(6) },
];

const Money = ({ v }: { v: [string, string, string, string] }) => (
  <span className="adm-stack" style={{ display: "inline-grid" }}><span style={A.tot0}>{v[0]}</span><span style={A.tot1}>{v[1]}</span><span style={A.tot2}>{v[2]}</span><span style={A.tot3}>{v[3]}</span></span>
);

export const PosScene = () => (
  <div className="adm-window pos" aria-hidden="true" style={{ ["--adm-dur" as string]: `${POS_MS}ms` }}>
    <style dangerouslySetInnerHTML={{ __html: tl.css() }} />
    <div className="adm-chrome"><span className="adm-dots"><i /><i /><i /></span><span className="adm-url">{DOMAIN}/pos</span></div>
    <div className="pos-app">
      <nav className="pos-rail">
        <img src="/tour/cds/logo.webp" alt="" width={26} height={26} />
        <i className="is-on"><ShoppingCart size={13} /></i><i><Receipt size={13} /></i><i><CircleDollarSign size={13} /></i><i><RotateCcw size={13} /></i><i><Wallet size={13} /></i><i><BarChart3 size={13} /></i>
        <span className="pos-rail-bottom"><i><Settings size={13} /></i><i><LogOut size={13} /></i></span>
      </nav>
      <div className="pos-body">
        <header className="pos-top">
          <Bell size={12} /><HelpCircle size={12} />
          <span className="pos-user"><i><User size={11} /></i><span><b>Comercializadora DS</b><small><Wallet size={8} /> Caja abierta</small></span></span>
          <LogOut size={12} />
        </header>
        <div className="pos-cols">
          <section className="pos-left">
            <h3>Agregar productos</h3>
            <div className="pos-search-row">
              <span className="pos-search" data-tap="search" style={A.searchFocus}><Search size={11} /> <Typed text="gorra" placeholder="Buscar por nombre, descripción o SKU" style={A.searchType} phStyle={A.searchPh} /></span>
              <span className="pos-scan"><ScanBarcode size={13} /></span>
            </div>
            <div className="adm-stack">
              <div className="pos-actions" style={A.actions}>
                {[["Agregar cliente", <User size={12} key="i" />], ["Aplicar descuento", <Percent size={12} key="i" />], ["Agregar nota", <StickyNote size={12} key="i" />], ["Crear producto", <Tag size={12} key="i" />], ["Agregar envío", <Truck size={12} key="i" />]].map(([l, i]) => (
                  <div key={l as string} className="pos-action"><span>{i}</span><b>{l}</b></div>
                ))}
              </div>
              <div className="pos-results" style={A.results}>
                {results.map(r => (
                  <div key={r.id} className="pos-prod" data-tap={r.id} style={r.id === "ranch" ? A.ranchPress : r.id === "cuerno" ? A.cuernoPress : undefined}>
                    <img src={r.photo} alt="" width={120} height={90} />
                    <b>{r.name}</b>
                    <span><em>{r.price}</em><small>{r.stock} en stock</small></span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <aside className="pos-cart">
            <p className="pos-cart-head"><b>Venta</b><small>Vaciar</small></p>
            <div className="pos-cart-body">
              <div className="pos-empty" style={A.empty}>
                <ShoppingCart size={24} />
                <b>Carrito vacío</b>
                <small>Escaneá o buscá los productos que el cliente quiere comprar</small>
                <span className="pos-btn"><Search size={10} /> Buscar productos</span>
                <span className="pos-btn is-ghost"><ScanBarcode size={10} /> Escanear productos</span>
              </div>
              <div className="pos-items" style={A.cartOut}>
                <div style={{ ...A.item1, overflow: "hidden" }}>
                  <div className="pos-item">
                    <img src={P(1)} alt="" width={36} height={36} />
                    <span><b>Ranch Life (12)</b><small>C$215,00 c/u</small></span>
                    <span className="pos-qty"><i><Minus size={8} /></i><span className="adm-stack"><b style={A.q1a}>1</b><b style={A.q1b}>2</b></span><i data-tap="plus" style={A.plusPress}><Plus size={8} /></i></span>
                    <span className="adm-stack pos-line"><b style={A.q1a}>C$215,00</b><b style={A.q1b}>C$430,00</b></span>
                  </div>
                </div>
                <div style={{ ...A.item2, overflow: "hidden" }}>
                  <div className="pos-item">
                    <img src={P(3)} alt="" width={36} height={36} />
                    <span><b>Cuerno Bravo (12)</b><small>C$225,00 c/u</small></span>
                    <span className="pos-qty"><i><Minus size={8} /></i><b>1</b><i><Plus size={8} /></i></span>
                    <b className="pos-line">C$225,00</b>
                  </div>
                </div>
              </div>
            </div>
            <div className="pos-cart-foot">
              <p><span>Subtotal (<Money v={["0", "1", "2", "3"]} /> productos)</span><b><Money v={["C$0,00", "C$215,00", "C$440,00", "C$655,00"]} /></b></p>
              <span className="pos-cobrar" data-tap="cobrar" style={anims(A.cobrarBtn, A.cobrarPress)}>Cobrar <Money v={["C$0,00", "C$215,00", "C$440,00", "C$655,00"]} /></span>
            </div>
          </aside>
        </div>
      </div>

      {/* Cobro */}
      <div className="adm-dialog-veil pos-veil" style={A.modal}>
        <div className="adm-stack">
          <div className="adm-dialog pos-pay" style={A.pay}>
            <p className="pos-pay-total"><small>Total</small><b>C$655,00</b></p>
            <p className="pos-pay-label">Medio de pago</p>
            <div className="pos-methods">
              <span data-tap="efectivo" style={A.efe}><Banknote size={13} /> Efectivo</span>
              <span><Building2 size={13} /> Transferencia</span>
              <span><CreditCard size={13} /> Tarjeta</span>
              <span><Smartphone size={13} /> Pago móvil</span>
            </div>
            <div style={{ ...A.cash, overflow: "hidden" }}>
              <label className="pos-pay-label">Efectivo recibido</label>
              <span className="inv-field" data-tap="recibido" style={A.recFocus}>C$ <Typed text="1.000" placeholder="0,00" style={A.recType} phStyle={A.recPh} /></span>
              <p className="pos-vuelto"><span>Vuelto</span><b className="adm-stack"><span style={A.vuelto0}>C$0,00</span><span style={A.vuelto1}>C$345,00</span></b></p>
            </div>
            <p className="pos-split">Pagar por partes (varios métodos)</p>
            <span className="pos-confirm" data-tap="confirm" style={A.confirmPress}>
              <span className="adm-stack"><span style={A.confirmTxt}>Confirmar cobro</span><span style={A.confirmLoad}>Cobrando…</span></span>
            </span>
          </div>
          <div className="adm-dialog pos-done" style={A.done}>
            <span className="pos-check" style={A.check}><Check size={22} strokeWidth={3} /></span>
            <b>Venta cobrada</b>
            <div className="pos-receipt">
              <p className="pos-receipt-title"><FileText size={10} /> Comprobante</p>
              <p><span>Ranch Life (12) x2</span><span>C$430,00</span></p>
              <p><span>Cuerno Bravo (12) x1</span><span>C$225,00</span></p>
              <p className="is-total"><span>Total</span><span>C$655,00</span></p>
              <p><span>Efectivo</span><span>C$1.000,00</span></p>
              <p><span>Vuelto</span><span>C$345,00</span></p>
            </div>
            <div className="pos-done-btns">
              <span className="pos-btn is-ghost"><Printer size={10} /> Imprimir recibo</span>
              <span className="pos-btn is-wa"><MessageCircle size={10} /> Enviar por WhatsApp</span>
            </div>
            <span className="pos-confirm" data-tap="nueva" style={A.nuevaPress}>Nueva venta</span>
          </div>
        </div>
      </div>
    </div>

    <SceneCursor taps={[
      { t: T.search, at: "[data-tap=search]", dx: -60 },
      { t: T.ranch, at: "[data-tap=ranch]" },
      { t: T.cuerno, at: "[data-tap=cuerno]" },
      { t: T.plus, at: "[data-tap=plus]" },
      { t: T.cobrar, at: "[data-tap=cobrar]" },
      { t: T.efectivo, at: "[data-tap=efectivo]" },
      { t: T.recibido, at: "[data-tap=recibido]", dx: -40 },
      { t: T.confirm, at: "[data-tap=confirm]" },
      { t: T.nueva, at: "[data-tap=nueva]" },
    ]} />
    <Veil />
  </div>
);
