import { BarChart3, ChevronLeft, ChevronRight, ClipboardList, FileText, Handshake, Instagram, MessagesSquare, Package, Palette, ShoppingCart, Store, Users, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { OrderScene, ORDER_MS, orderSteps, StepChips } from "./ProductTour";
import { OrdersScene, ORDERS_MS, ordersSteps } from "./tour/scenes/Orders";
import { InventoryScene, INVENTORY_MS, inventorySteps } from "./tour/scenes/Inventory";
import { EditorScene, EDITOR_MS, editorSteps } from "./tour/scenes/Editor";
import { PosScene, POS_MS, posSteps } from "./tour/scenes/Pos";
import { ChatsScene, CHATS_MS, chatsSteps } from "./tour/scenes/Chats";
import { MetaScene, META_MS, metaSteps } from "./tour/scenes/Meta";
import { ReportsScene, REPORTS_MS, reportsSteps } from "./tour/scenes/Reports";
import { AnalyticsScene, ANALYTICS_MS, analyticsSteps } from "./tour/scenes/Analytics";
import { SellersScene, SELLERS_MS, sellersSteps } from "./tour/scenes/Sellers";
import { TeamScene, TEAM_MS, teamSteps } from "./tour/scenes/Team";
import { useSceneSteps, type SceneStep } from "./tour/useSceneSteps";
import * as M from "./tour/scenes/Mobile";

// ─── Carrusel de funciones con animaciones ───────────────────────────────────
// Cada diapositiva es una escena animada (HTML + CSS, no video) de una parte de
// CatalogoHoy. Al terminar una vuelta pasa sola a la siguiente; las pestañas,
// las flechas y los chips de pasos dejan navegar a mano (y frenan el avance
// automático).

type Slide = {
  id: string;
  tab: string;
  icon: LucideIcon;
  title: string;
  description: string;
  durationMs: number;
  steps: readonly SceneStep[];
  scene: ReactNode;
  kind: "phone" | "desktop";
  /** Versión para quien entra desde el teléfono (pantallas reales del panel en móvil). */
  mobile?: { scene: ReactNode; durationMs: number; steps: readonly SceneStep[] };
};

const ADMIN_MS = 15000;

const slides: Slide[] = [
  {
    id: "catalogo",
    tab: "Catálogo público",
    icon: Store,
    title: "Tu tienda online, lista para vender",
    description: "Tu cliente entra a tu enlace, elige, arma su pedido y te lo envía por WhatsApp con todo detallado.",
    durationMs: ORDER_MS,
    steps: orderSteps,
    scene: <OrderScene />,
    kind: "phone",
  },
  {
    id: "inventario",
    tab: "Inventario",
    icon: Package,
    title: "Crea un producto en segundos",
    description: "Nombre, fotos, categoría, precio y stock en una sola pantalla. Se publica en tu catálogo al guardar.",
    durationMs: INVENTORY_MS,
    steps: inventorySteps,
    scene: <InventoryScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileProducts />, durationMs: M.M_PRODUCTS_MS, steps: M.mProductsSteps },
  },
  {
    id: "ordenes",
    tab: "Órdenes",
    icon: ClipboardList,
    title: "Cada pedido, ordenado y a la vista",
    description: "Los pedidos del catálogo llegan solos a tu panel. Míralos en lista o en tablero y muévelos de estado arrastrándolos.",
    durationMs: ORDERS_MS,
    steps: ordersSteps,
    scene: <OrdersScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileOrders />, durationMs: M.M_ORDERS_MS, steps: M.mOrdersSteps },
  },
  {
    id: "editor",
    tab: "Editar catálogo",
    icon: Palette,
    title: "Dale a tu catálogo el estilo de tu marca",
    description: "Elige entre temas listos, cambia colores, fondo y botones, y mira el resultado al instante en la vista previa.",
    durationMs: EDITOR_MS,
    steps: editorSteps,
    scene: <EditorScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileEditor />, durationMs: M.M_EDITOR_MS, steps: M.mEditorSteps },
  },
  {
    id: "pos",
    tab: "Punto de venta",
    icon: ShoppingCart,
    title: "Vende también en tu tienda física",
    description: "Busca o escanea productos, cobra en efectivo, transferencia o tarjeta y entrega el recibo. El stock se descuenta solo.",
    durationMs: POS_MS,
    steps: posSteps,
    scene: <PosScene />,
    kind: "desktop",
    mobile: { scene: <M.MobilePos />, durationMs: M.M_POS_MS, steps: M.mPosSteps },
  },
  {
    id: "chats",
    tab: "Chats",
    icon: MessagesSquare,
    title: "WhatsApp, Instagram, Messenger y TikTok en una sola bandeja",
    description: "Conecta tus cuentas y habla con tus clientes desde CatalogoHoy: respuestas rápidas, notas para tu equipo y su historial de pedidos al lado.",
    durationMs: CHATS_MS,
    steps: chatsSteps,
    scene: <ChatsScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileChat />, durationMs: M.M_CHAT_MS, steps: M.mChatSteps },
  },
  {
    id: "meta",
    tab: "Instagram y Facebook",
    icon: Instagram,
    title: "Tu catálogo en Instagram y Facebook, con tu Píxel de Meta",
    description: "Conecta tu cuenta de Meta en un paso: el catálogo se sincroniza solo y el Píxel con Conversions API registra cada visita, carrito y pedido.",
    durationMs: META_MS,
    steps: metaSteps,
    scene: <MetaScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileMeta />, durationMs: M.M_META_MS, steps: M.mMetaSteps },
  },
  {
    id: "reportes",
    tab: "Reportes",
    icon: FileText,
    title: "Reportes de tu negocio en un clic",
    description: "Elige el periodo y qué incluir: ventas, ganancia, métodos de pago, productos más vendidos y mejores días. Guárdalo como plantilla y repítelo cada mes.",
    durationMs: REPORTS_MS,
    steps: reportsSteps,
    scene: <ReportsScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileReports />, durationMs: M.M_REPORTS_MS, steps: M.mReportsSteps },
  },
  {
    id: "analiticas",
    tab: "Analíticas",
    icon: BarChart3,
    title: "Mira quién visita tu catálogo y cuándo",
    description: "Visitas, visitantes únicos y las horas en que más te miran, para saber cuándo publicar y desde qué dispositivos compran.",
    durationMs: ANALYTICS_MS,
    steps: analyticsSteps,
    scene: <AnalyticsScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileAnalytics />, durationMs: M.M_ANALYTICS_MS, steps: M.mAnalyticsSteps },
  },
  {
    id: "vendedores",
    tab: "Vendedores",
    icon: Handshake,
    title: "Cada vendedor con su link y su comisión",
    description: "Dale a cada vendedor su propio link del catálogo. Sus pedidos le llegan a su WhatsApp y la comisión se calcula sola con cada venta completada.",
    durationMs: SELLERS_MS,
    steps: sellersSteps,
    scene: <SellersScene />,
    kind: "desktop",
    mobile: { scene: <M.MobileSellers />, durationMs: M.M_SELLERS_MS, steps: M.mSellersSteps },
  },
  {
    id: "equipo",
    tab: "Equipo",
    icon: Users,
    title: "Trabaja en equipo, con permisos a tu medida",
    description: "Invita a tu equipo por correo y elige qué puede ver, crear, editar o eliminar en cada módulo. Todo queda en el historial.",
    durationMs: TEAM_MS,
    steps: teamSteps,
    scene: <TeamScene />,
    kind: "desktop",
  },
];

/** Escala la ventana del panel (960×628) al ancho disponible. */
const Scaled = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / 960)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="w-full max-w-[960px]" style={{ height: 628 * scale }}>
      <div style={{ width: 960, transform: `scale(${scale})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
};

/** true en pantallas de teléfono (< 768 px): ahí se muestran las versiones móviles. */
const useIsPhone = () => {
  const query = "(max-width: 767px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
};

const FeatureShowcase = () => {
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(true);
  const phone = useIsPhone();
  const base = slides[index];
  const slide = phone && base.mobile ? { ...base, ...base.mobile, kind: "phone" as const } : base;
  const go = (i: number) => { setAuto(false); setIndex((i + slides.length) % slides.length); };
  const { stageRef, active, jumpTo } = useSceneSteps(slide.steps, slide.durationMs, () => {
    if (auto) setIndex(i => (i + 1) % slides.length);
  });

  // En móvil las pestañas se desplazan de lado: deja visible la activa.
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = tabsRef.current;
    const tab = row?.children[index] as HTMLElement | undefined;
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
  }, [index]);

  return (
    <div className="feature-showcase">
      <div className="mx-auto flex min-h-[12.5rem] max-w-xl flex-col justify-end text-center md:block md:min-h-0" aria-live="polite">
        <h3 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{slide.title}</h3>
        <p className="mt-2 text-muted-foreground md:text-lg">{slide.description}</p>
      </div>

      <div ref={tabsRef} className="relative -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-auto md:max-w-4xl md:flex-wrap md:justify-center md:overflow-visible" role="tablist" aria-label="Funciones de CatalogoHoy">
        {slides.map((s, i) => (
          <button key={s.id} type="button" role="tab" aria-selected={i === index} onClick={() => go(i)}
            className={`inline-flex flex-none items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${i === index ? "border-foreground bg-foreground text-white" : "border-border bg-white text-foreground/75 hover:bg-muted"}`}>
            <s.icon className="h-4 w-4" /> {s.tab}
          </button>
        ))}
      </div>

      <div className="relative mt-6 flex items-center justify-center gap-3">
        <button type="button" onClick={() => go(index - 1)} aria-label="Función anterior" className="hidden h-11 w-11 flex-none items-center justify-center rounded-full border border-border bg-white shadow-sm hover:bg-muted md:flex"><ChevronLeft className="h-5 w-5" /></button>
        <div ref={stageRef} key={`${slide.id}-${slide.kind}`} className={`tour-stage flex min-w-0 flex-1 justify-center ${slide.kind === "desktop" ? "is-desktop" : ""}`}>
          {slide.kind === "desktop" ? <Scaled>{slide.scene}</Scaled> : slide.scene}
        </div>
        <button type="button" onClick={() => go(index + 1)} aria-label="Función siguiente" className="hidden h-11 w-11 flex-none items-center justify-center rounded-full border border-border bg-white shadow-sm hover:bg-muted md:flex"><ChevronRight className="h-5 w-5" /></button>
      </div>

      <StepChips steps={slide.steps} active={active} onSelect={i => { setAuto(false); jumpTo(i); }} label={`Pasos de ${slide.tab}`} />

      <div className="mt-5 flex justify-center gap-2 md:hidden">
        {slides.map((s, i) => <button key={s.id} type="button" aria-label={s.tab} onClick={() => go(i)} className={`h-2 rounded-full transition-all ${i === index ? "w-6 bg-foreground" : "w-2 bg-border"}`} />)}
      </div>
    </div>
  );
};

export default FeatureShowcase;
