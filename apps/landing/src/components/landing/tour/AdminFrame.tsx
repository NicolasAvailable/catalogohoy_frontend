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
import * as frame from "./snaps/frame";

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



/** Pinta una captura del panel real (html + css generados en snaps/). */
export const Snap = ({ html, className = "", style }: { html: string; className?: string; style?: CSSProperties }) => (
  <div className={`snap ${className}`} style={style} dangerouslySetInnerHTML={{ __html: html }} />
);

/**
 * La ventana mide 960×628: 28 px de barra del navegador y 600 px de panel,
 * que es el panel real de 1280×800 a escala 0,75. La barra lateral y la
 * superior son capturas del panel real. Con `real`, el contenido de la
 * escena también va en píxeles reales (1046×748); sin él, en la escala
 * reducida de las escenas anteriores (784×561).
 */
export const AdminFrame = ({ active, url, children, sideScroll = 0, style, real = false, bare = false }: {
  active: SideKey; url: string; children: ReactNode; sideScroll?: number; style?: CSSProperties; real?: boolean; bare?: boolean;
}) => (
  <div className="adm-window" aria-hidden="true" style={style}>
    <div className="adm-chrome">
      <span className="adm-dots"><i /><i /><i /></span>
      <span className="adm-url">{DOMAIN}{url}</span>
    </div>
    <div className="adm-app">
      <style>{frame.css}{`.adm-real li[data-k="${active}"]{background-color:${frame.activeBg}}.adm-real [data-side-list]>li{transform:translateY(-${sideScroll / 0.75}px)}`}</style>
      <div className="adm-real">
        {!bare && <Snap html={frame.side} className="adm-real-side" />}
        {!bare && <Snap html={frame.nav} className="adm-real-nav" />}
        {real && <div className={bare ? "adm-real-full" : "adm-real-body"}>{children}</div>}
      </div>
      {!real && <div className="adm-body">{children}</div>}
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
