import {
  BarChart3,
  ChevronDown,
  ClipboardList,
  Crown,
  DollarSign,
  ExternalLink,
  FileText,
  Gift,
  Handshake,
  HelpCircle,
  Home,
  Instagram,
  Loader,
  LogOut,
  MessageCircle,
  MessagesSquare,
  PanelLeft,
  QrCode,
  Receipt,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  SquareUser,
  Store,
  Tag,
  Users,
  X,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { Anim } from "./timeline";
import "./admin-tour.css";
import "./scenes.css";

// ─── Marco del panel de administración ───────────────────────────────────────
// Ventana de navegador + barra lateral y barra superior del panel real
// (/admin), con los datos de Comercializadora DS. Las escenas ponen su
// contenido adentro; mide 960×628 y el carrusel la escala.

export const STORE = "Comercializadora DS";
export const DOMAIN = "comercializadora-ds.catalogohoy.com";
export const P = (n: number) => `/tour/cds/p${n}.webp`;

export type SideKey =
  | "inicio" | "productos" | "categorias" | "ordenes" | "asistente" | "clientes" | "analiticas" | "reportes"
  | "gastos" | "vendedores" | "tasas" | "equipo" | "referidos" | "catalogo" | "editar" | "pos" | "meta" | "chat";

const NEW = <span className="adm-new">Nuevo</span>;

const side: { k?: SideKey; label: string; icon?: ReactNode; sub?: boolean; badge?: ReactNode; section?: boolean; caret?: boolean }[] = [
  { k: "inicio", label: "Inicio", icon: <Home size={13} /> },
  { label: "Gestión", section: true },
  { label: "Productos", icon: <Tag size={13} />, caret: true },
  { k: "productos", label: "Listado de productos", sub: true },
  { k: "categorias", label: "Categorías", sub: true },
  { k: "ordenes", label: "Ordenes", icon: <ClipboardList size={13} />, badge: <span className="adm-count">51</span> },
  { k: "asistente", label: "Asistente WhatsApp", icon: <MessageCircle size={13} />, badge: <span className="adm-beta">Beta</span> },
  { k: "clientes", label: "Clientes", icon: <SquareUser size={13} /> },
  { k: "analiticas", label: "Analíticas", icon: <BarChart3 size={13} /> },
  { k: "reportes", label: "Reportes", icon: <FileText size={13} /> },
  { k: "gastos", label: "Gastos y facturas", icon: <Receipt size={13} />, badge: NEW },
  { k: "vendedores", label: "Vendedores", icon: <Handshake size={13} />, badge: NEW },
  { k: "tasas", label: "Tasas del día", icon: <DollarSign size={13} /> },
  { k: "equipo", label: "Equipo", icon: <Users size={13} /> },
  { k: "referidos", label: "Referidos", icon: <Gift size={13} />, badge: NEW },
  { label: "Canales de venta", section: true },
  { k: "catalogo", label: "Mi catálogo", icon: <Store size={13} />, caret: true },
  { label: "Ver mi catálogo", sub: true, badge: <ExternalLink size={10} className="ml-auto" /> },
  { k: "editar", label: "Editar", sub: true },
  { k: "pos", label: "Punto de venta", icon: <ShoppingCart size={13} />, badge: NEW },
  { k: "meta", label: "Instagram y Facebook", icon: <Instagram size={13} />, badge: NEW },
  { k: "chat", label: "Chat", icon: <MessagesSquare size={13} />, badge: <span className="adm-count">99+</span> },
];

export const AdminFrame = ({ active, url, children, sideScroll = 0, style }: { active: SideKey; url: string; children: ReactNode; sideScroll?: number; style?: CSSProperties }) => (
  <div className="adm-window" aria-hidden="true" style={style}>
    <div className="adm-chrome">
      <span className="adm-dots"><i /><i /><i /></span>
      <span className="adm-url">{DOMAIN}{url}</span>
    </div>
    <div className="adm-app">
      <aside className="adm-side">
        <div className="adm-brand">
          <img src="/tour/cds/logo.webp" alt="" width={28} height={28} />
          <span><b>{STORE}</b><small>{DOMAIN}</small></span>
          <PanelLeft size={12} className="adm-brand-toggle" />
        </div>
        <nav className="adm-side-list">
          <div style={{ transform: `translateY(${-sideScroll}px)` }}>
            {side.map(item => item.section
              ? <p key={item.label}>{item.label}</p>
              : (
                <a key={item.label} className={`${item.sub ? "adm-sub" : ""} ${item.k === active ? "is-active" : ""}`}>
                  {item.icon}{item.label}{item.badge}{item.caret && <ChevronDown size={11} className="ml-auto" />}
                </a>
              ))}
          </div>
        </nav>
        <span className="adm-logout"><LogOut size={12} /> Cerrar sesión</span>
      </aside>
      <div className="adm-main">
        <header className="adm-top">
          <span className="adm-logo"><ShoppingBag size={16} /> CatalogoHoy</span>
          <span className="adm-top-right">
            <Share2 size={12} /><QrCode size={12} />
            <span className="adm-pill is-violet"><Sparkles size={10} /> 240 créditos</span>
            <span className="adm-pill is-plan"><Crown size={10} /> Avanzado</span>
            <HelpCircle size={12} />
            <span className="adm-lang">ES <ChevronDown size={9} /></span>
            <span className="adm-avatar">D</span> Daniel Soto
          </span>
        </header>
        <div className="adm-body">{children}</div>
      </div>
    </div>
  </div>
);

/** Aviso del panel: ngx-sonner arriba a la derecha (carga → listo). */
export const Sonner = ({ text, loading, style, className = "" }: { text: string; loading?: boolean; style?: Anim; className?: string }) => (
  <div className={`adm-sonner ${className}`} style={style}>
    <span className="adm-sonner-x"><X size={8} strokeWidth={2.5} /></span>
    {loading
      ? <Loader size={13} className="adm-sonner-spin" />
      : (
        <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
        </svg>
      )}
    <span>{text}</span>
  </div>
);

/** Texto que se escribe: placeholder hasta que empieza, luego las letras. */
export const Typed = ({ text, placeholder, style, phStyle }: { text: string; placeholder?: string; style: Anim; phStyle?: Anim }) => (
  <span className="adm-typed">
    {placeholder && <span className="adm-ph" style={phStyle}>{placeholder}</span>}
    <span className="adm-typed-text" style={style}>{text}</span>
  </span>
);

/** Velo blanco que tapa el salto al reiniciar la vuelta. */
export const Veil = () => <span className="adm-veil" />;
