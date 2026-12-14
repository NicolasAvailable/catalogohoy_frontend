import {
  ArrowLeft,
  Banknote,
  Building2,
  CheckCheck,
  ChevronRight,
  Eye,
  Heart,
  MessageCircle,
  Minus,
  Phone as PhoneIcon,
  Plus,
  Search,
  Share2,
  ShoppingCart,
  SlidersHorizontal,
  Video,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { TOUR_POSTER } from "./TourPlaceholder";
import { useSceneSteps, type SceneStep } from "./tour/useSceneSteps";
import "./product-tour.css";

// ─── Tour animado del producto ───────────────────────────────────────────────
// No es un video: es HTML + keyframes CSS (product-tour.css) que replica el
// catálogo real de CatalogoHoy (product-card, product-detail-modal, carrito y
// la vista /checkout) con los datos, el tema, el logo y las fotos de una tienda
// real: Comercializadora DS (imágenes en public/tour/cds).
// Todas las animaciones duran TOUR_MS y se repiten; la línea de tiempo vive en
// los % de cada keyframe. Los chips de abajo leen el tiempo de la animación para
// marcar la vista actual, y al tocarlos saltan a ese momento.

const TOUR_MS = 16000;

const steps = [
  { id: "catalogo", label: "Catálogo", from: 0 },
  { id: "producto", label: "Producto", from: 13.5 },
  { id: "carrito", label: "Carrito", from: 28.5 },
  { id: "checkout", label: "Checkout", from: 43.5 },
  { id: "whatsapp", label: "Pedido por WhatsApp", from: 72.5 },
] as const;

const store = {
  name: "Comercializadora DS",
  location: "Caracas, Distrito Capital, Venezuela",
  hours: "8:00 AM - 5:00 PM",
  about: ["🧢 Gorras & mercadería al por mayor", "📍 Caracas, Venezuela 🇻🇪"],
  logo: "/tour/cds/logo.webp",
  banner: "/tour/cds/banner.webp",
  categories: ["Ver todos", "Gorras", "Pantalones", "Camisetas"],
};

const products = [
  { name: "Ranch Life", tier: "12", price: 215, photo: "/tour/cds/p1.webp" },
  { name: "Gamu Ranch", tier: "12 piezas", price: 195, photo: "/tour/cds/p2.webp" },
  { name: "Cuerno Bravo", tier: "12 piezas", price: 225, photo: "/tour/cds/p3.webp" },
  { name: "Beniu", tier: "12 piezas", price: 195, photo: "/tour/cds/p4.webp" },
];
const item = products[0];

const Phone = ({ children, poster }: { children: ReactNode; poster?: string }) => (
  <div className="tour-phone" aria-hidden="true">
    <div className="tour-notch" />
    <div className="tour-screen">
      {children}
      {poster && <img className="tour-poster" src={poster} width={280} height={600} alt="" />}
    </div>
  </div>
);

const StatusBar = ({ dark = false }: { dark?: boolean }) => (
  <div className={`tour-status ${dark ? "is-dark" : ""}`}>
    <span>9:41</span>
    <span className="tour-status-icons"><i /><i /><i /></span>
  </div>
);

const Radio = ({ className = "" }: { className?: string }) => <span className={`tour-radio ${className}`} />;

/** El recorrido completo de una compra, de catálogo a WhatsApp. */
const OrderScene = ({ poster }: { poster?: string }) => (
  <Phone poster={poster}>
    {/* 1 · Catálogo */}
    <div className="tour-layer tour-store tour-l-catalog">
      <div className="tour-store-banner">
        <StatusBar dark />
        <img src={store.banner} alt="" width={640} height={267} />
        <div className="tour-store-actions"><span><Heart size={10} /></span><span><Share2 size={10} /></span><span><MessageCircle size={10} /></span></div>
      </div>
      <div className="tour-store-logo"><img src={store.logo} alt="" width={160} height={156} /></div>
      <div className="tour-store-info">
        <p className="tour-store-name">{store.name}</p>
        <p>{store.location}</p>
        <p><b>Abierto</b> · {store.hours}</p>
        {store.about.map(line => <p key={line} className="tour-store-about">{line}</p>)}
      </div>
      <div className="tour-store-cats">
        <Search size={12} /><SlidersHorizontal size={12} />
        {store.categories.map((c, i) => <span key={c} className={i === 0 ? "is-active" : ""}>{c}</span>)}
      </div>
      <div className="tour-store-grid">
        {products.map((p, i) => (
          <div key={p.name} className="tour-card">
            <div className="tour-card-photo">
              <img src={p.photo} alt="" width={320} height={320} loading="lazy" />
              <span className="tour-badge">Al mayor</span>
            </div>
            <p className="tour-card-name">{p.name}</p>
            <p className="tour-card-tier"><span>{p.tier}</span><b>${p.price}</b></p>
            <span className={`tour-btn-outline ${i === 0 ? "tour-press-more" : ""}`}><Eye size={10} /> Ver más</span>
          </div>
        ))}
      </div>
      <div className="tour-cart-pill"><ShoppingCart size={11} /> Ver Carrito (0)</div>
    </div>

    {/* 2 · Detalle del producto (product-detail-modal, mayorista) */}
    <div className="tour-layer tour-l-product">
      <div className="tour-modal">
        <div className="tour-modal-photo">
          <img src={item.photo} alt="" width={560} height={560} />
          <span className="tour-modal-close"><X size={11} /></span>
        </div>
        <div className="tour-modal-thumbs"><img src={item.photo} alt="" width={56} height={56} /><img src={products[2].photo} alt="" width={56} height={56} /></div>
        <span className="tour-chip-cat">GORRAS</span>
        <p className="tour-modal-name">RANCH LIFE</p>
        <div className="tour-modal-tiers">
          <small>Precios al mayor</small>
          <div className="tour-tier">
            <span><small>{item.tier}</small><b>${item.price}</b></span>
            <span className="tour-btn-solid tour-press-buy"><ShoppingCart size={10} /> Comprar</span>
          </div>
        </div>
      </div>
    </div>

    {/* 3 · Carrito de Compras */}
    <div className="tour-layer tour-store tour-panel tour-l-cart">
      <StatusBar />
      <div className="tour-panel-head"><ArrowLeft size={14} /><b>Carrito de Compras</b><u>Vaciar Carrito</u></div>
      <div className="tour-panel-body">
        <div className="tour-cart-item">
          <img src={item.photo} alt="" width={56} height={56} />
          <div><p>Ranch Life (12)</p><p className="tour-swap"><span className="tour-q1">$215</span><span className="tour-q2">$430</span></p></div>
          <span className="tour-qty"><i><Minus size={9} /></i><span className="tour-swap"><b className="tour-q1">1</b><b className="tour-q2">2</b></span><i className="tour-press-plus"><Plus size={9} /></i></span>
        </div>
      </div>
      <div className="tour-checkout-btn tour-press-pay">
        <span className="tour-checkout-count tour-swap"><b className="tour-q1">1</b><b className="tour-q2">2</b></span>
        <span>Ir a pagar</span>
        <span className="tour-checkout-total tour-swap"><span className="tour-q1">$215</span><span className="tour-q2">$430</span></span>
        <ChevronRight size={13} />
      </div>
    </div>

    {/* 4 · Checkout (vista /checkout) */}
    <div className="tour-layer tour-store tour-l-checkout">
      <StatusBar />
      <div className="tour-co-head">
        <ArrowLeft size={14} /><b>Checkout</b><img src={store.logo} alt="" width={22} height={22} />
        <small>{store.name}</small>
      </div>
      <div className="tour-co-viewport">
        <div className="tour-co-scroll">
          <section className="tour-co-card">
            <h4>Cliente</h4>
            <label>Nombre <em>*</em></label>
            <span className="tour-input"><span className="tour-typed">Carlos Méndez</span></span>
            <label>Número de WhatsApp <em>*</em></label>
            <span className="tour-phone-row"><span className="tour-input">🇻🇪 +58</span><span className="tour-input tour-typed-phone"><span className="tour-typed tour-typed-2">8820 1234</span></span></span>
          </section>
          <section className="tour-co-card">
            <h4>Artículos <small>Añadir artículo</small></h4>
            <div className="tour-co-item"><img src={item.photo} alt="" width={56} height={56} /><span><p>Ranch Life (12)</p><p>$430 · x2</p></span><X size={11} /></div>
          </section>
          <section className="tour-co-card">
            <h4>Envío <em>*</em></h4>
            <div className="tour-option tour-opt-pickup"><Radio className="tour-r-pickup" /> Recoger en el local <small>Gratis</small></div>
            <div className="tour-option tour-opt-ship tour-press-ship"><Radio className="tour-r-ship" /> Envío nacional <small>Gratis</small></div>
          </section>
          <section className="tour-co-card">
            <h4>Método de pago <em>*</em></h4>
            <div className="tour-option"><Radio /> <Banknote size={12} /> Efectivo</div>
            <div className="tour-option tour-opt-transfer tour-press-transfer"><Radio className="tour-r-transfer" /> <Building2 size={12} /> Transferencia</div>
          </section>
          <section className="tour-co-card">
            <h4>Resumen del pedido</h4>
            <p className="tour-sum"><span>Artículos (2)</span><span>$430</span></p>
            <p className="tour-sum tour-swap-row"><span className="tour-swap"><span className="tour-s-pickup">Recoger en el local</span><span className="tour-s-ship">Envío nacional</span></span><span>Gratis</span></p>
            <p className="tour-sum is-total"><span>Total</span><span>$430</span></p>
          </section>
          <div className="tour-order-btn tour-press-order"><MessageCircle size={12} /> Realizar pedido (Vendedor 1)</div>
        </div>
      </div>
    </div>

    {/* 5 · El pedido llega al WhatsApp del negocio */}
    <div className="tour-layer tour-l-chat">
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
        <div className="tour-bubble tour-bubble-out tour-msg">
          <p>¡Hola! Me gustaría hacer un pedido:</p>
          <p><b>Nombre:</b> Carlos Méndez<br /><b>Teléfono:</b> +58 412 820 1234</p>
          <p><b>Productos:</b><br />• Ranch Life (12) x2 - $430</p>
          <p><b>Total:</b> $430</p>
          <p><b>Envío:</b> Envío nacional (Gratis)</p>
          <p><b>Método de pago:</b> Transferencia<br />Por favor compartir los datos para realizar el pago.</p>
          <span className="tour-ticks">4:12 p. m. <CheckCheck size={11} /></span>
        </div>
        <div className="tour-bubble tour-bubble-in tour-reply">¡Hola Carlos! 🙌 Te paso los datos de la transferencia y mañana sale tu envío.</div>
      </div>
    </div>

    <span className="tour-cursor"><span className="tour-cursor-dot" /></span>
    <span className="tour-ripple" />
  </Phone>
);

// Fuentes que solo usa el tour (temas del catálogo en el editor): se piden al
// montar el tour para no cargarlas en el <head> de todas las páginas.
const TOUR_FONTS = "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;600;700&family=Space+Grotesk:wght@500;700&family=Nunito:wght@600;800&family=Poppins:wght@500;600&display=swap";
const useTourFonts = () => useEffect(() => {
  if (document.querySelector(`link[href="${TOUR_FONTS}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = TOUR_FONTS;
  document.head.appendChild(link);
}, []);

// Cuadro de la línea de tiempo que muestra el poster (catálogo ya visible, antes
// del primer toque). La escena arranca ahí para que el cambio sea invisible.
const POSTER_AT_MS = 480;
// Lo que se ve en el primer cuadro: si arranca sin esto, el teléfono se ve
// vacío (fotos en blanco, texto en otra tipografía) hasta que todo llega.
const FIRST_FRAME_IMAGES = [store.banner, store.logo, ...products.map((p) => p.photo)];
const FIRST_FRAME_FONTS = ['500 16px "Playfair Display"', '400 16px "Playfair Display"'];
// Con red muy lenta no se espera para siempre: el poster ya es el cuadro real.
const READY_TIMEOUT_MS = 6000;

const loadImage = (src: string) =>
  new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = src;
  });

/**
 * true cuando las fotos y tipografías del primer cuadro ya están: hasta
 * entonces la escena sigue congelada bajo el poster.
 */
const useFirstFrameReady = () => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let done = false;
    const finish = () => { if (!done) { done = true; setReady(true); } };
    const fonts = document.fonts ? FIRST_FRAME_FONTS.map((f) => document.fonts.load(f).catch(() => undefined)) : [];
    Promise.all([...FIRST_FRAME_IMAGES.map(loadImage), ...fonts]).then(finish);
    const t = window.setTimeout(finish, READY_TIMEOUT_MS);
    return () => { done = true; window.clearTimeout(t); };
  }, []);
  return ready;
};

const ProductTour = () => {
  useTourFonts();
  const { stageRef, active, jumpTo } = useSceneSteps(steps, TOUR_MS);
  const ready = useFirstFrameReady();

  // Congelada en el cuadro del poster hasta que todo está; luego sigue desde ahí.
  useEffect(() => {
    const anims = stageRef.current?.getAnimations({ subtree: true }) ?? [];
    anims.forEach((a) => { a.currentTime = POSTER_AT_MS; });
  }, [stageRef, ready]);

  return (
    <section className="tour-section" aria-labelledby="tour-title">
      <h2 id="tour-title" className="sr-only">Mira cómo se compra en un catálogo de CatalogoHoy</h2>
      <div className={`tour-stage${ready ? "" : " is-loading"}`} ref={stageRef}>
        <OrderScene poster={ready ? undefined : TOUR_POSTER} />
      </div>
      <StepChips steps={steps} active={active} onSelect={jumpTo} label="Pasos de la compra" />
    </section>
  );
};

export const StepChips = ({ steps: list, active, onSelect, label }: { steps: readonly SceneStep[]; active: number; onSelect: (i: number) => void; label: string }) => (
  <div className="tour-tabs" role="tablist" aria-label={label}>
    {list.map((s, i) => (
      <button key={s.id} type="button" role="tab" aria-selected={i === active} className="tour-tab" onClick={() => onSelect(i)}>
        {s.label}
      </button>
    ))}
  </div>
);

export { OrderScene, steps as orderSteps, TOUR_MS as ORDER_MS };
export default ProductTour;
