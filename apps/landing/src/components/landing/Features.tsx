import { motion } from "framer-motion";
import { lazy, Suspense } from "react";

// Chunk aparte (escenas animadas del tour); el hueco reserva su alto.
const FeatureShowcase = lazy(() => import("@/components/landing/FeatureShowcase"));

// Sección "Qué incluye": encabezado + carrusel animado de funciones. Las filas
// con mockups estáticos (catálogo, pedidos, tasas/sin comisión) se reemplazaron
// por el carrusel; quedan en el historial de git si se quieren recuperar.

const Features = ({ embedded = false }: { embedded?: boolean }) => {
  return (
    <section id="features" aria-labelledby="features-heading" className={`pt-10 pb-16 md:pt-14 md:pb-20 ${embedded ? "" : "bg-white"}`}>
      <div className="container mx-auto max-w-6xl px-6">
        {/* Encabezado de sección */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.6 }}
          className="mx-auto mb-10 max-w-2xl text-center"
        >
          <p className="mb-3 text-sm font-bold uppercase tracking-wider text-primary">
            Qué incluye
          </p>
          <h2
            id="features-heading"
            className="font-display text-3xl font-extrabold leading-tight tracking-tight text-foreground md:text-4xl lg:text-5xl"
          >
            Qué incluye CatalogoHoy
            <br />
            
          </h2>
        </motion.div>

        {/* Carrusel animado de funciones (catálogo, inventario, órdenes) */}
        <Suspense fallback={<div aria-hidden="true" className="min-h-[900px] md:min-h-[820px]" />}>
          <FeatureShowcase />
        </Suspense>
      </div>
    </section>
  );
};

export default Features;
