import { Cake, CakeSlice, Check, CheckCheck, Cookie, Croissant, Phone as PhoneIcon, ShoppingBag, Video } from "lucide-react";
import { useState, type ReactNode } from "react";

// ─── Tour animado del producto ───────────────────────────────────────────────
// No es un video: es HTML + keyframes CSS (clases `tour-*` en index.css). Todas
// las animaciones de una escena duran lo mismo (--tour-dur) y se repiten en
// bucle, así que la línea de tiempo vive en los porcentajes de cada keyframe.
// Pesa casi nada, se ve nítido en cualquier pantalla y los textos se editan
// aquí sin volver a grabar. Con prefers-reduced-motion se muestra el estado final.

const products = [
  { name: "Torta de chocolate", price: 18, Icon: Cake, tone: "from-amber-200 to-orange-300" },
  { name: "Cheesecake", price: 15, Icon: CakeSlice, tone: "from-rose-100 to-pink-200" },
  { name: "Croissants x4", price: 8, Icon: Croissant, tone: "from-yellow-100 to-amber-200" },
  { name: "Galletas x12", price: 6, Icon: Cookie, tone: "from-orange-100 to-amber-300" },
];

const Phone = ({ children }: { children: ReactNode }) => (
  <div className="tour-phone" aria-hidden="true">
    <div className="tour-notch" />
    <div className="tour-screen">{children}</div>
  </div>
);

const StatusBar = ({ dark = false }: { dark?: boolean }) => (
  <div className={`tour-status ${dark ? "text-white" : "text-foreground"}`}>
    <span>9:41</span>
    <span className="tour-status-icons"><i /><i /><i /></span>
  </div>
);

/** Escena 1: el cliente arma su pedido y llega por WhatsApp. */
const WhatsAppOrderScene = () => (
  <Phone>
    {/* Pantalla 1: catálogo */}
    <div className="tour-layer tour-s1-catalog bg-white">
      <StatusBar />
      <div className="px-4 pb-3 pt-1 text-center">
        <div className="mx-auto mb-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-rose-300 to-amber-300 text-white">
          <CakeSlice size={20} />
        </div>
        <p className="text-sm font-bold">Dulce Horno</p>
        <p className="text-[10px] text-emerald-600">Abierto · Entrega a domicilio</p>
      </div>
      <div className="flex gap-1.5 px-3 pb-2 text-[10px] font-semibold">
        <span className="rounded-full bg-foreground px-2.5 py-1 text-white">Todos</span>
        <span className="rounded-full bg-muted px-2.5 py-1">Tortas</span>
        <span className="rounded-full bg-muted px-2.5 py-1">Panadería</span>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3">
        {products.map(({ name, price, Icon, tone }, i) => (
          <div key={name} className="overflow-hidden rounded-xl border border-border/70">
            <div className={`flex h-[72px] items-center justify-center bg-gradient-to-br ${tone} text-foreground/70`}>
              <Icon size={30} strokeWidth={1.5} />
            </div>
            <div className="p-2">
              <p className="truncate text-[10px] font-medium">{name}</p>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[11px] font-bold">${price}</span>
                <span className={`tour-add ${i === 0 ? "tour-add-1" : i === 3 ? "tour-add-2" : ""}`}>
                  <span className="tour-add-plus">+</span>
                  <Check size={10} strokeWidth={3} className="tour-add-check" />
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="tour-cartbar">
        <ShoppingBag size={14} />
        <span className="tour-swap">
          <span className="tour-cart-1">1 producto · $18</span>
          <span className="tour-cart-2">2 productos · $24</span>
        </span>
        <span className="ml-auto">Ver pedido</span>
      </div>
    </div>

    {/* Pantalla 2: resumen del pedido */}
    <div className="tour-layer tour-s1-cart flex flex-col bg-white">
      <StatusBar />
      <p className="px-4 pt-2 text-base font-bold">Tu pedido</p>
      <div className="mt-3 space-y-2 px-4">
        {[products[0], products[3]].map(({ name, price, Icon, tone }) => (
          <div key={name} className="flex items-center gap-2.5 rounded-xl border border-border/70 p-2">
            <span className={`flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br ${tone}`}><Icon size={16} /></span>
            <span className="flex-1 text-[11px] font-medium">1 × {name}</span>
            <span className="text-[11px] font-bold">${price}</span>
          </div>
        ))}
      </div>
      <div className="mx-4 mt-3 space-y-1 border-t border-dashed border-border pt-3 text-[11px]">
        <div className="flex justify-between text-muted-foreground"><span>Entrega</span><span>Delivery</span></div>
        <div className="flex justify-between text-muted-foreground"><span>Pago</span><span>Pago móvil</span></div>
        <div className="flex justify-between pt-1 text-sm font-bold"><span>Total</span><span>$24</span></div>
      </div>
      <div className="tour-wa-button">Enviar pedido por WhatsApp</div>
    </div>

    {/* Pantalla 3: el pedido llega al WhatsApp del negocio */}
    <div className="tour-layer tour-s1-chat flex flex-col bg-[#efeae2]">
      <div className="bg-[#075e54]">
        <StatusBar dark />
        <div className="flex items-center gap-2 px-3 pb-2.5 text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-rose-300 to-amber-300"><CakeSlice size={13} /></span>
          <span className="flex-1 leading-tight">
            <span className="block text-[12px] font-semibold">Dulce Horno</span>
            <span className="block text-[9px] opacity-80">en línea</span>
          </span>
          <Video size={14} /><PhoneIcon size={13} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="tour-bubble tour-bubble-out tour-s1-msg">
          <p className="font-semibold">¡Hola! Quiero hacer este pedido 🛍️</p>
          <p className="mt-1">1 × Torta de chocolate · $18<br />1 × Galletas x12 · $6</p>
          <p className="mt-1 font-semibold">Total: $24 · Pedido #1024</p>
          <p className="mt-1 text-[#027eb5] underline">dulcehorno.catalogohoy.com/p/1024</p>
          <span className="tour-ticks"><CheckCheck size={12} /></span>
        </div>
        <div className="tour-bubble tour-bubble-in tour-s1-reply">
          ¡Recibido! Tu pedido sale hoy a las 4 pm 🙌
        </div>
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
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === active}
              className="tour-tab"
              onClick={() => setActive(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

export default ProductTour;
