import {
  ArrowUpDown,
  BarChart3,
  Calendar,
  ChevronDown,
  ClipboardList,
  Copy,
  Crown,
  Eye,
  FileText,
  Home,
  ImagePlus,
  LayoutGrid,
  List,
  MessageCircle,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  PlusCircle,
  QrCode,
  Search,
  Share2,
  Sparkles,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import "./admin-tour.css";

// ─── Escenas del panel (admin) para el carrusel de funciones ─────────────────
// Réplica en HTML del panel real de CatalogoHoy (/admin/products,
// /admin/products/create y /admin/orders en vista Tablero) con los datos de
// Comercializadora DS. Igual que el tour del catálogo: todo es CSS con
// keyframes en admin-tour.css, cada escena dura --adm-dur y se repite.

const STORE = "Comercializadora DS";
const P = (n: number) => `/tour/cds/p${n}.webp`;

/** Ventana de navegador + panel con barra lateral, a tamaño fijo (960×600). */
const AdminFrame = ({ active, url, children }: { active: "productos" | "ordenes"; url: string; children: ReactNode }) => (
  <div className="adm-window" aria-hidden="true">
    <div className="adm-chrome">
      <span className="adm-dots"><i /><i /><i /></span>
      <span className="adm-url">{url}</span>
    </div>
    <div className="adm-app">
      <aside className="adm-side">
        <div className="adm-brand">
          <img src="/tour/cds/logo.webp" alt="" width={28} height={28} />
          <span><b>{STORE}</b><small>comercializadora-ds.catalogohoy.com</small></span>
        </div>
        <a><Home size={13} /> Inicio</a>
        <p>Gestión</p>
        <a className={active === "productos" ? "is-open" : ""}><Tag size={13} /> Productos <ChevronDown size={11} className="ml-auto" /></a>
        <a className={`adm-sub ${active === "productos" ? "is-active" : ""}`}>Listado de productos</a>
        <a className="adm-sub">Categorías</a>
        <a className={active === "ordenes" ? "is-active" : ""}><ClipboardList size={13} /> Ordenes <span className="adm-count adm-swap"><b className="adm-c1">51</b><b className="adm-c2">52</b></span></a>
        <a><Users size={13} /> Clientes</a>
        <a><BarChart3 size={13} /> Analíticas</a>
        <a><FileText size={13} /> Reportes</a>
        <a><Wallet size={13} /> Gastos y facturas</a>
        <a><Users size={13} /> Equipo</a>
        <p>Canales de venta</p>
        <a><Store size={13} /> Mi catálogo</a>
        <a><LayoutGrid size={13} /> Punto de venta</a>
      </aside>
      <div className="adm-main">
        <header className="adm-top">
          <span className="adm-logo"><Package size={15} /> CatalogoHoy</span>
          <span className="adm-top-right">
            <Share2 size={12} /><QrCode size={12} />
            <span className="adm-pill is-violet"><Sparkles size={10} /> 240 créditos</span>
            <span className="adm-pill is-violet"><Crown size={10} /> Avanzado</span>
            <span className="adm-avatar">D</span> Daniel Soto
          </span>
        </header>
        <div className="adm-body">{children}</div>
      </div>
    </div>
  </div>
);

const products = [
  { n: 1, name: "Ranch Life", stock: "∞ Infinito", price: 215 },
  { n: 2, name: "Gamu Ranch", stock: "∞ Infinito", price: 195 },
  { n: 3, name: "Cuerno Bravo", stock: "36", price: 225 },
  { n: 4, name: "Beniu", stock: "24", price: 195 },
  { n: 6, name: "Factory SnapBack", stock: "∞ Infinito", price: 185 },
];

const Row = ({ n, photo, name, stock, price, className = "" }: { n: number; photo: string; name: string; stock: string; price: number; className?: string }) => (
  <div className={`adm-row ${className}`}>
    <span className="adm-grip">⋮⋮</span><span className="adm-check" />
    {/* La numeración se corre en 1 cuando aparece el producto nuevo arriba */}
    <span className="adm-num adm-swap"><span className="adm-num-a">{n}</span><span className="adm-num-b">{n + 1}</span></span>
    <img src={photo} alt="" width={40} height={40} />
    <span className="adm-pname"><b>{name}</b><small className="adm-tag">AL MAYOR</small></span>
    <span className="adm-stock">{stock}</span>
    <span className="adm-input">C$ {price}</span>
    <span className="adm-muted">-</span>
    <span className="adm-actions"><i><Pencil size={10} /></i><i><Eye size={10} /></i><i><Share2 size={10} /></i><i><MoreVertical size={10} /></i></span>
  </div>
);

/** Inventario: de la lista de productos a crear uno nuevo y verlo publicado. */
export const InventoryScene = () => (
  <div className="adm-scene adm-inv">
    <AdminFrame active="productos" url="comercializadora-ds.catalogohoy.com/admin/products">
      {/* Lista de productos */}
      <div className="adm-layer adm-inv-list">
        <div className="adm-head">
          <h1>Productos</h1>
          <span className="adm-btn"><ArrowUpDown size={11} /> Exportar/Importar</span>
          <span className="adm-btn"><LayoutGrid size={11} /> Edición masiva</span>
          <span className="adm-btn is-primary adm-press-create"><PlusCircle size={11} /> Crear producto</span>
        </div>
        <div className="adm-filters">
          <span className="adm-search"><Search size={11} /> Buscar por nombre, descripción o SKU...</span>
          <span className="adm-select">Categoría <ChevronDown size={11} /></span>
          <span className="adm-select">Ordenar <ChevronDown size={11} /></span>
        </div>
        <div className="adm-table">
          <div className="adm-thead"><span /><span>#</span><span>Producto</span><span>Stock</span><span>Precio</span><span>Promocional</span><span>Acciones</span></div>
          <div className="adm-new-row">
            <Row n={0} photo={P(5)} name="Fit Placa Premium" stock="60" price={350} className="is-new" />
          </div>
          {products.map((p, i) => <Row key={p.name} n={i + 1} photo={P(p.n)} name={p.name} stock={p.stock} price={p.price} />)}
        </div>
      </div>

      {/* Crear producto */}
      <div className="adm-layer adm-inv-form">
        <div className="adm-head">
          <h1>Crear producto</h1>
          <span className="adm-btn">Cancelar</span>
          <span className="adm-btn is-primary adm-save adm-press-save">Guardar cambios</span>
        </div>
        <div className="adm-form-viewport">
          <div className="adm-form-scroll">
            <section className="adm-card">
              <h3>Nombre y Descripción</h3>
              <label>Nombre <em>*</em></label>
              <span className="adm-field adm-focus-name"><span className="adm-type adm-type-name">Fit Placa Premium</span><span className="adm-ph adm-ph-name">Franela de manga corta</span></span>
              <label>Descripción <small>(Opcional)</small><span className="adm-ai"><Sparkles size={10} /> Mejorar con IA</span></label>
              <div className="adm-editor">
                <div className="adm-toolbar"><b>B</b><i>I</i><u>U</u><span>Normal</span></div>
                <p><span className="adm-type adm-type-desc">Gorra con placa metálica premium y ajuste snapback.</span></p>
              </div>
            </section>
            <section className="adm-card">
              <h3>Categorías</h3>
              <label>Seleccionar categorías</label>
              <span className="adm-field adm-cat"><span className="adm-swap"><span className="adm-ph adm-ph-cat">Seleccionar categorías</span><span className="adm-chip-cat">Gorras <X size={9} /></span></span><ChevronDown size={11} className="ml-auto" /></span>
            </section>
            <section className="adm-card">
              <h3>Fotos y multimedia</h3>
              <div className="adm-drop">
                <span className="adm-drop-empty"><ImagePlus size={18} /> Arrastrá, soltá o subí fotos o videos del producto</span>
                <span className="adm-drop-photo"><img src={P(5)} alt="" width={180} height={320} /><small>Portada</small></span>
              </div>
              <span className="adm-btn is-ai"><Sparkles size={10} /> Generar imagen con IA</span>
            </section>
            <section className="adm-card">
              <h3>Precios</h3>
              <div className="adm-grid2">
                <span><label>Precio de venta <em>*</em></label><span className="adm-field adm-focus-price">C$ <span className="adm-swap"><span className="adm-ph-price">0.00</span><span className="adm-type adm-type-price">350.00</span></span></span></span>
                <span><label>Precio promocional</label><span className="adm-field">C$ 0.00</span></span>
              </div>
            </section>
            <section className="adm-card">
              <h3>Inventario</h3>
              <label>Stock</label>
              <span className="adm-radio-row adm-r-inf"><i /> Infinito</span>
              <span className="adm-radio-row adm-r-lim"><i /> Limitado</span>
              <span className="adm-field adm-stock-field">Unidades: <span className="adm-type adm-type-stock">60</span></span>
            </section>
          </div>
        </div>
      </div>

      <div className="adm-toast adm-inv-toast"><span>✓</span> Producto guardado</div>
      <span className="adm-cursor adm-inv-cursor"><span className="tour-cursor-dot" /></span>
      <span className="adm-ripple adm-inv-ripple" />
    </AdminFrame>
  </div>
);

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
    <AdminFrame active="ordenes" url="comercializadora-ds.catalogohoy.com/admin/orders">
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
