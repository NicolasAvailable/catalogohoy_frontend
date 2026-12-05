import Navbar from "@/components/landing/Navbar";
import { lazy, Suspense } from "react";

// Chunk aparte (escenas animadas del tour); el hueco reserva su alto.
const FeatureShowcase = lazy(() => import("@/components/landing/FeatureShowcase"));
import Features from "@/components/landing/Features";
import AiFeatures from "@/components/landing/AiFeatures";
import CTA from "@/components/landing/CTA";
import Footer from "@/components/landing/Footer";
import { usePageMeta } from "@/hooks/use-page-meta";

const Funciones = () => {
  usePageMeta({
    title: "Funciones: ERP, catálogo, WhatsApp, POS e IA | CatalogoHoy",
    description:
      "Todo lo que tu negocio necesita en un solo lugar: catálogo digital, pedidos por WhatsApp, órdenes, inventario, Punto de Venta, clientes, reportes, Instagram/Facebook, asistente de WhatsApp e IA.",
    path: "/features",
  });

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main>
        {/* Hero + secciones de contenido = UN solo bloque con degradado
            vertical blanco→azul (blanco arriba, azul abajo). Sin corte de
            color: las secciones (antes bg-white) van transparentes con
            `embedded` y muestran el degradado de la página. */}
        <div
          style={{
            background:
              "linear-gradient(180deg, #ffffff 0%, #f4f8ff 55%, #dbeafe 100%)",
          }}
        >
          <section className="pt-32 pb-4 md:pt-40">
            <div className="container mx-auto px-4 max-w-3xl text-center">
              <h1 className="font-display font-extrabold text-4xl md:text-5xl text-foreground leading-tight">
                Funciones de CatalogoHoy
              </h1>
              <p className="mt-4 text-lg text-muted-foreground">
                Todas las herramientas para mostrar tus productos, recibir
                pedidos por WhatsApp y hacer crecer tu negocio desde un solo
                lugar.
              </p>
            </div>
          </section>
          {/* Showcase estilo teléfono anotado (la demo en video vive en el
              home, #how-it-works — acá iba duplicada). */}
          <Suspense fallback={<div aria-hidden="true" className="min-h-[900px] md:min-h-[820px]" />}>
            <FeatureShowcase />
          </Suspense>
          <Features embedded />
          <AiFeatures embedded />
        </div>
        <CTA />
      </main>
      <Footer />
    </div>
  );
};

export default Funciones;
