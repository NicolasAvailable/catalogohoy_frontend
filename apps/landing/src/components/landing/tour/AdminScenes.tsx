import {
  ArrowUpDown,
  Calendar,
  ChevronDown,
  Copy,
  LayoutGrid,
  List,
  MessageCircle,
  Plus,
  PlusCircle,
  Search,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { AdminFrame, P } from "./AdminFrame";

// ─── Órdenes ─────────────────────────────────────────────────────────────────
// Réplica de /admin/orders en vista Tablero con los datos de Comercializadora
// DS. Keyframes escritos a mano en admin-tour.css (duración --adm-dur, 15 s).

export { InventoryScene } from "./scenes/Inventory";

const Status = ({ s }: { s: "Pendiente" | "A crédito" | "Completada" | "Cancelada" }) => (
  <span className={`adm-status is-${s === "A crédito" ? "credito" : s.toLowerCase()}`}><i />{s}<ChevronDown size={9} /></span>
);

const OrderCard = ({ id, date, name, status, photo, item, total, className = "" }: { id: number; date: string; name: string; status: "Pendiente" | "A crédito" | "Completada" | "Cancelada"; photo?: string; item: string; total: string; className?: string }) => (
  <div className={`adm-ocard is-${status === "A crédito" ? "credito" : status.toLowerCase()} ${className}`}>
    <p className="adm-ocard-top"><span>#{id}</span><small>{date}</small></p>
    <b>{name}</b>
    <Status s={status} />
    <p className="adm-ocard-item">{photo && <img src={photo} alt="" width={20} height={20} />}{item}</p>
    <p className="adm-ocard-foot"><small>1 producto</small><b>{total}</b></p>
  </div>
);

/** Órdenes: llega un pedido, se revisa el detalle y se mueve en el tablero. */
export const OrdersScene = () => (
  <div className="adm-scene adm-ord">
    <AdminFrame active="ordenes" url="/admin/orders">
      <div className="adm-layer adm-ord-board">
        <div className="adm-head">
          <span><h1>Órdenes</h1><small className="adm-sub-title">Gestiona los pedidos y el estado de ventas de tu catálogo</small></span>
          <span className="adm-btn"><ArrowUpDown size={11} /> Exportar/Importar</span>
          <span className="adm-btn is-primary"><PlusCircle size={11} /> Crear orden manual</span>
        </div>
        <div className="adm-tabs"><span className="is-active">Órdenes</span><span>Métricas</span><span className="adm-view"><span><List size={10} /> Lista</span><span className="is-active"><LayoutGrid size={10} /> Tablero</span></span></div>
        <div className="adm-board">
          <div className="adm-board-bar"><span className="adm-search"><Search size={11} /> Buscar por nombre, SKU o ID...</span><span className="adm-select"><Calendar size={11} /> Seleccionar fecha</span></div>
          <div className="adm-cols">
            <div className="adm-col is-pendiente">
              <p className="adm-col-head"><i />Pendiente <span className="adm-swap"><b className="adm-n-a">2</b><b className="adm-n-b">3</b><b className="adm-n-c">2</b></span></p>
              <div className="adm-slot-in"><OrderCard id={72} date="Hoy, 4:12 p. m." name="Carlos Méndez" status="Pendiente" photo={P(1)} item="Ranch Life (12)" total="C$430,00" className="adm-card-72 adm-press-card" /></div>
              <div className="adm-slot-out" />
              <OrderCard id={71} date="Hoy, 1:28 p. m." name="Kevin Rodríguez" status="Pendiente" photo={P(2)} item="Gamu Ranch (12)" total="C$195,00" />
              <OrderCard id={68} date="Ayer, 11:46 a. m." name="Variedades Rosita" status="Pendiente" photo={P(4)} item="Beniu (12)" total="C$195,00" />
            </div>
            <div className="adm-col is-credito">
              <p className="adm-col-head"><i />A crédito <b>1</b></p>
              <OrderCard id={66} date="23 nov, 12:41 p. m." name="Tienda El Gallo" status="A crédito" photo={P(3)} item="Cuerno Bravo (12)" total="C$450,00" />
            </div>
            <div className="adm-col is-completada">
              <p className="adm-col-head"><i />Completada <span className="adm-swap"><b className="adm-k-a">16</b><b className="adm-k-b">17</b></span></p>
              <div className="adm-slot-done"><OrderCard id={72} date="Hoy, 4:12 p. m." name="Carlos Méndez" status="Completada" photo={P(1)} item="Ranch Life (12)" total="C$430,00" className="is-dropped" /></div>
              <OrderCard id={67} date="Hoy, 9:05 a. m." name="Venta en tienda" status="Completada" photo={P(6)} item="Factory SnapBack (12)" total="C$185,00" />
              <OrderCard id={61} date="Ayer, 11:36 a. m." name="Juan Pérez" status="Completada" photo={P(1)} item="Ranch Life (12)" total="C$215,00" />
            </div>
            <div className="adm-col is-cancelada">
              <p className="adm-col-head"><i />Cancelada <b>3</b></p>
              <OrderCard id={70} date="30 nov, 12:26 p. m." name="Marlon" status="Cancelada" photo={P(6)} item="Factory SnapBack (12)" total="C$185,00" />
            </div>
          </div>
        </div>
      </div>

      {/* Tarjeta "arrastrada" de Pendiente a Completada */}
      <div className="adm-ghost"><OrderCard id={72} date="Hoy, 4:12 p. m." name="Carlos Méndez" status="Pendiente" photo={P(1)} item="Ranch Life (12)" total="C$430,00" /></div>

      {/* Detalle de la orden */}
      <div className="adm-layer adm-ord-detail">
        <div className="adm-panel">
          <p className="adm-panel-head"><b>Orden #72</b><Status s="Pendiente" /><X size={13} className="ml-auto adm-press-close" /></p>
          <div className="adm-panel-grid">
            <span><small>Cliente</small><b>Carlos Méndez</b></span>
            <span><small>WhatsApp</small><b className="is-wa"><MessageCircle size={10} /> +505 8820 1234</b></span>
            <span><small>Envío</small><b><Truck size={10} /> Envío nacional</b></span>
            <span><small>Pago</small><b><Wallet size={10} /> Transferencia</b></span>
          </div>
          <div className="adm-panel-items">
            <p><img src={P(1)} alt="" width={34} height={34} /><span><b>Ranch Life (12)</b><small>Al mayor · 12 piezas</small></span><span>x2</span><b>C$430,00</b></p>
          </div>
          <p className="adm-panel-total"><span>Total</span><b>C$430,00</b></p>
          <div className="adm-panel-actions"><span className="adm-btn is-wa"><MessageCircle size={11} /> Escribir por WhatsApp</span><span className="adm-btn"><Copy size={11} /> Descargar PDF</span></div>
        </div>
      </div>

      <div className="adm-toast adm-ord-toast"><span><Plus size={11} /></span> Nueva orden #72 · Carlos Méndez</div>
      <span className="adm-cursor adm-ord-cursor"><span className="tour-cursor-dot" /></span>
      <span className="adm-ripple adm-ord-ripple" />
    </AdminFrame>
  </div>
);
