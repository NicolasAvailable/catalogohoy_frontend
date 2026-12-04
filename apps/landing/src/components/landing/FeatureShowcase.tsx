import { ChevronLeft, ChevronRight, ClipboardList, Package, Store, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { OrderScene, ORDER_MS, orderSteps, StepChips } from "./ProductTour";
import { InventoryScene, OrdersScene } from "./tour/AdminScenes";
import { useSceneSteps, type SceneStep } from "./tour/useSceneSteps";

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
    durationMs: ADMIN_MS,
    steps: [
      { id: "lista", label: "Productos", from: 0 },
      { id: "crear", label: "Crear producto", from: 12 },
      { id: "fotos", label: "Fotos y categoría", from: 34 },
      { id: "precio", label: "Precio y stock", from: 50 },
      { id: "publicado", label: "Publicado", from: 70 },
    ],
    scene: <InventoryScene />,
    kind: "desktop",
  },
  {
    id: "ordenes",
    tab: "Órdenes",
    icon: ClipboardList,
    title: "Cada pedido, ordenado y a la vista",
    description: "Los pedidos del catálogo llegan solos a tu panel. Revisa el detalle y muévelos por estado en el tablero.",
    durationMs: ADMIN_MS,
    steps: [
      { id: "nueva", label: "Nueva orden", from: 0 },
      { id: "detalle", label: "Detalle", from: 15 },
      { id: "tablero", label: "Mover en el tablero", from: 45 },
      { id: "completada", label: "Completada", from: 64 },
    ],
    scene: <OrdersScene />,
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

const FeatureShowcase = () => {
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(true);
  const slide = slides[index];
  const go = (i: number) => { setAuto(false); setIndex((i + slides.length) % slides.length); };
  const { stageRef, active, jumpTo } = useSceneSteps(slide.steps, slide.durationMs, () => {
    if (auto) setIndex(i => (i + 1) % slides.length);
  });

  return (
    <div className="feature-showcase">
      <div className="mb-8 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Funciones de CatalogoHoy">
        {slides.map((s, i) => (
          <button key={s.id} type="button" role="tab" aria-selected={i === index} onClick={() => go(i)}
            className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-[15px] font-semibold transition-colors ${i === index ? "border-foreground bg-foreground text-white" : "border-border bg-white text-foreground/75 hover:bg-muted"}`}>
            <s.icon className="h-4 w-4" /> {s.tab}
          </button>
        ))}
      </div>

      <div className="mx-auto max-w-xl text-center" aria-live="polite">
        <h3 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{slide.title}</h3>
        <p className="mt-2 text-muted-foreground md:text-lg">{slide.description}</p>
      </div>

      <div className="relative mt-8 flex items-center justify-center gap-3">
        <button type="button" onClick={() => go(index - 1)} aria-label="Función anterior" className="hidden h-11 w-11 flex-none items-center justify-center rounded-full border border-border bg-white shadow-sm hover:bg-muted md:flex"><ChevronLeft className="h-5 w-5" /></button>
        <div ref={stageRef} key={slide.id} className={`tour-stage flex min-w-0 flex-1 justify-center ${slide.kind === "desktop" ? "is-desktop" : ""}`}>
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
