import {
  ArrowLeft,
  CheckCheck,
  ChevronRight,
  Heart,
  MessageCircle,
  Minus,
  Phone as PhoneIcon,
  Plus,
  PlusCircle,
  Search,
  Share2,
  ShoppingCart,
  SlidersHorizontal,
  Video,
} from "lucide-react";
import { useState, type ReactNode } from "react";

// ─── Tour animado del producto ───────────────────────────────────────────────
// No es un video: es HTML + keyframes CSS (clases `tour-*` en index.css) que
// replica el catálogo real de CatalogoHoy (product-card, cart-drawer y
// checkout-drawer de libs/catalogohoy/e-commerce) con los datos, logo y fotos
// de una tienda real (Delineat.ve, imágenes en public/tour/delineat).
// Todas las animaciones de una escena duran --tour-dur y se repiten, así que la
// línea de tiempo vive en los % de cada keyframe. Con prefers-reduced-motion se
// muestra solo el estado final.

const RATE = 926.36; // Bs. por $ usado en la demo
const usd = (n: number) => `$${n.toLocaleString("es-VE", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const bs = (n: number) => `Bs. ${(n * RATE).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const store = {
  name: "Delineat.ve",
  location: "Venezuela",
  hours: "9:00 AM - 7:00 PM",
  about: "Delinea-t │ Belleza y cuidado personal.",
  logo: "/tour/delineat/logo.webp",
  banner: "/tour/delineat/banner.webp",
  categories: ["Salome makeup", "Moira", "Dolce Bella"],
};

const products = [
  { name: "Eyebrow Cream Premium – Salomé Make Up", desc: "Pomada para cejas de la Línea Premium", price: 8.13, photo: "/tour/delineat/p1.webp" },
  { name: "High Coverage Concealer – Salomé Make Up", desc: "Gama de correctores de alta cobertura", price: 5, photo: "/tour/delineat/p2.webp" },
  { name: "Light High Coverage Concealer Premium", desc: "Corrector de textura ligera", price: 8.22, photo: "/tour/delineat/p3.webp" },
  { name: "Trío Facial Contour, Blush & Highlighter", desc: "Esculpe e ilumina tu rostro", price: 7.8, photo: "/tour/delineat/p4.webp" },
];
const cart = [products[0], products[1]];
const total = cart.reduce((sum, p) => sum + p.price, 0);

const Phone = ({ children }: { children: ReactNode }) => (
  <div className="tour-phone" aria-hidden="true">
    <div className="tour-notch" />
    <div className="tour-screen">{children}</div>
  </div>
);

const StatusBar = ({ dark = false }: { dark?: boolean }) => (
  <div className={`tour-status ${dark ? "text-white" : ""}`}>
    <span>9:41</span>
    <span className="tour-status-icons"><i /><i /><i /></span>
  </div>
);

/** Escena 1: el cliente arma su pedido en el catálogo y llega por WhatsApp. */
const WhatsAppOrderScene = () => (
  <Phone>
    {/* 1 · Catálogo (plantilla banner-centered) */}
    <div className="tour-layer tour-store tour-s1-catalog">
      <div className="tour-store-banner">
        <StatusBar />
        <img src={store.banner} alt="" width={600} height={252} />
        <div className="tour-store-actions"><span><Heart size={11} /></span><span><Share2 size={11} /></span><span><MessageCircle size={11} /></span></div>
      </div>
      <div className="tour-store-logo"><img src={store.logo} alt="" width={80} height={80} /></div>
      <div className="tour-store-info">
        <p className="tour-store-name">{store.name}</p>
        <p>{store.location}</p>
        <p><b>Abierto</b> · {store.hours}</p>
        <p className="tour-store-about">{store.about}</p>
      </div>
      <div className="tour-store-cats">
        <Search size={12} /><SlidersHorizontal size={12} />
        <span className="is-active">Ver todos</span>
        {store.categories.map(c => <span key={c}>{c}</span>)}
      </div>
      <div className="tour-store-grid">
        {products.map((p, i) => (
          <div key={p.name} className="tour-card">
            <div className="tour-card-photo"><img src={p.photo} alt="" width={300} height={400} loading="lazy" /></div>
            <p className="tour-card-name">{p.name}</p>
            <p className="tour-card-desc">{p.desc}…</p>
            <p className="tour-card-price">{usd(p.price)}</p>
            <p className="tour-card-bs">{bs(p.price)}</p>
            <div className={`tour-card-cta ${i < 2 ? `tour-cta-${i + 1}` : ""}`}>
              <span className="tour-cta-add"><PlusCircle size={11} /> Agregar</span>
              {i < 2 && <span className="tour-cta-qty"><Minus size={10} /><b>1</b><Plus size={10} /></span>}
            </div>
          </div>
        ))}
      </div>
      <div className="tour-cart-pill">
        <ShoppingCart size={11} /> Ver Carrito (<span className="tour-swap"><span className="tour-count-0">0</span><span className="tour-count-1">1</span><span className="tour-count-2">2</span></span>)
      </div>
    </div>

    {/* 2 · Carrito de Compras (cart-drawer) */}
    <div className="tour-layer tour-store tour-panel tour-s1-cart">
      <StatusBar />
      <div className="tour-panel-head"><ArrowLeft size={14} /><b>Carrito de Compras</b><small>Vaciar Carrito</small></div>
      <div className="tour-panel-body">
        {cart.map(p => (
          <div key={p.name} className="tour-cart-item">
            <img src={p.photo} alt="" width={300} height={400} />
            <div>
              <p className="tour-card-name">{p.name}</p>
              <p className="tour-card-desc">{p.desc}…</p>
              <p className="tour-cart-price">{usd(p.price)} <small>{bs(p.price)}</small></p>
            </div>
            <span className="tour-cart-qty"><Minus size={9} /><b>1</b><Plus size={9} /></span>
          </div>
        ))}
      </div>
      <div className="tour-checkout-btn tour-press-a">
        <span className="tour-checkout-count">2</span>
        <span>Ir a pagar</span>
        <span className="tour-checkout-total">{usd(total)}<small>{bs(total)}</small></span>
        <ChevronRight size={13} />
      </div>
    </div>

    {/* 3 · Datos de contacto (checkout-drawer) */}
    <div className="tour-layer tour-store tour-panel tour-s1-checkout">
      <StatusBar />
      <div className="tour-panel-head"><ArrowLeft size={14} /><b>Datos de contacto</b></div>
      <div className="tour-panel-body tour-form">
        <label>Nombre<span className="tour-input"><span className="tour-typed">María González</span></span></label>
        <label>Teléfono<span className="tour-input">🇻🇪 +58&nbsp; 414 253 3898</span></label>
        <label>Comentarios<span className="tour-input is-muted">Indicaciones especiales...</span></label>
        <label>Método de pago
          <span className="tour-pay"><span className="is-active">Pago móvil</span><span>Zelle</span><span>Efectivo</span></span>
        </label>
      </div>
      <div className="tour-wa-button tour-press-b"><MessageCircle size={13} /> Hacer pedido</div>
    </div>

    {/* 4 · El pedido llega al WhatsApp del negocio */}
    <div className="tour-layer tour-s1-chat">
      <div className="tour-chat-head">
        <StatusBar dark />
        <div className="tour-chat-bar">
          <ArrowLeft size={13} />
          <img src={store.logo} alt="" width={28} height={28} />
          <span><b>{store.name}</b><small>en línea</small></span>
          <Video size={14} /><PhoneIcon size={13} />
        </div>
      </div>
      <div className="tour-chat-body">
        <div className="tour-bubble tour-bubble-out tour-s1-msg">
          <p>¡Hola! Me gustaría hacer un pedido:</p>
          <p><b>Nombre:</b> María González<br /><b>Teléfono:</b> +58 414 253 3898</p>
          <p><b>Productos:</b><br />1x Eyebrow Cream Premium – {usd(cart[0].price)}<br />1x High Coverage Concealer – {usd(cart[1].price)}</p>
          <p><b>Total:</b> {usd(total)} ({bs(total)})</p>
          <p><b>Método de pago:</b> Pago móvil</p>
          <span className="tour-ticks">4:12 p. m. <CheckCheck size={11} /></span>
        </div>
        <div className="tour-bubble tour-bubble-in tour-s1-reply">¡Hola María! 💖 Te paso los datos del pago móvil y lo enviamos hoy mismo.</div>
      </div>
    </div>

    <span className="tour-cursor tour-s1-cursor"><span className="tour-ripple" /></span>
  </Phone>
);

const scenes = [
  {
    id: "whatsapp",
    label: "Pedidos por WhatsApp",
    caption: "Tu cliente elige del catálogo y el pedido te llega listo por WhatsApp.",
    Scene: WhatsAppOrderScene,
  },
];

const ProductTour = () => {
  const [active, setActive] = useState(scenes[0].id);
  const scene = scenes.find(s => s.id === active) ?? scenes[0];

  return (
    <section className="tour-section" aria-labelledby="tour-title">
      <h2 id="tour-title" className="sr-only">Mira cómo funciona CatalogoHoy</h2>
      <div className="tour-stage">
        {/* key reinicia las animaciones al cambiar de escena */}
        <scene.Scene key={scene.id} />
      </div>
      <p className="tour-caption" aria-live="polite">{scene.caption}</p>
      {scenes.length > 1 && (
        <div className="tour-tabs" role="tablist" aria-label="Funciones">
          {scenes.map(s => (
            <button key={s.id} type="button" role="tab" aria-selected={s.id === active} className="tour-tab" onClick={() => setActive(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

export default ProductTour;
