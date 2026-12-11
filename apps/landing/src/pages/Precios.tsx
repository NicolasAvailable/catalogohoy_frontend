import Navbar from "@/components/landing/Navbar";
import Pricing from "@/components/landing/Pricing";
import CTA from "@/components/landing/CTA";
import Footer from "@/components/landing/Footer";
import { usePageMeta } from "@/hooks/use-page-meta";

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "CatalogoHoy",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: "https://catalogohoy.com",
  description:
    "Crea tu catálogo digital, comparte tus productos por WhatsApp y recibe órdenes online.",
  offers: [
    {
      "@type": "Offer",
      name: "Plan Gratis",
      description: "Hasta 10 productos, 1 catálogo",
      price: "0",
      priceCurrency: "USD",
    },
    {
      "@type": "Offer",
      name: "Plan Básico",
      description:
        "Hasta 100 productos, órdenes ilimitadas y 200 créditos de IA por mes.",
      price: "11.99",
      priceCurrency: "USD",
    },
    {
      "@type": "Offer",
      name: "Plan Pro",
      description:
        "Hasta 500 productos, 2 miembros de equipo y 350 créditos de IA por mes.",
      price: "19.99",
      priceCurrency: "USD",
    },
    {
      "@type": "Offer",
      name: "Plan Avanzado",
      description:
        "Productos ilimitados, dominio propio, hasta 3 miembros de equipo y soporte dedicado. 7 días de prueba gratis.",
      price: "34.99",
      priceCurrency: "USD",
    },
  ],
};

const Precios = () => {
  usePageMeta({
    title: "Precios y planes de catálogo digital | CatalogoHoy",
    description:
      "Planes de CatalogoHoy: empieza gratis y crece con los planes Pro y Avanzado. Catálogo digital, pedidos por WhatsApp, IA para tus fotos y más. El plan Avanzado incluye 7 días de prueba gratis, sin permanencia.",
    path: "/pricing",
    jsonLd: JSON_LD,
  });

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main>
        {/* Hero + planes = UNA sola sección con degradado blanco→azul (blanco
            arriba, azul abajo). Sin corte de color y sin título duplicado. */}
        <div
          style={{
            background:
              "linear-gradient(180deg, #ffffff 0%, #f1f6ff 45%, #dbeafe 100%)",
          }}
        >
          <section className="pt-32 pb-4 md:pt-40">
            <div className="container mx-auto px-4 max-w-3xl text-center">
              <h1 className="font-display font-extrabold text-4xl md:text-5xl text-foreground leading-tight">
                Planes y precios
              </h1>
              <p className="mt-4 text-lg text-muted-foreground">
                Empieza gratis y sube de plan cuando tu negocio lo necesite. Sin
                contratos, sin permanencia mínima y con la opción de pagar
                mensual, trimestral (10% de descuento) o anual (50% de descuento).
              </p>
            </div>
          </section>
          <Pricing embedded />
        </div>
        <CTA />
      </main>
      <Footer />
    </div>
  );
};

export default Precios;
