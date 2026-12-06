import { Suspense, useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import SmartAppBanner from "@/components/landing/SmartAppBanner";
import Index from "./pages/Index";
import { lazyPage } from "@/lib/lazy-page";
import { captureReferralFromUrl } from "@/lib/referral-cookie";
import { captureAttributionFromUrl } from "@/lib/attribution-cookie";

// Todas las páginas menos el inicio van en su propio chunk (el blog solo pesa
// ~800 KB de artículos). main.tsx precarga la de la URL actual antes de montar,
// así las páginas prerenderizadas no parpadean.
const PrivacyPolicy = lazyPage(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazyPage(() => import("./pages/TermsOfService"));
const DataDeletion = lazyPage(() => import("./pages/DataDeletion"));
const OrderRedirect = lazyPage(() => import("./pages/OrderRedirect"));
const PlanRedirect = lazyPage(() => import("./pages/PlanRedirect"));
const AdminRedirect = lazyPage(() => import("./pages/AdminRedirect"));
const EnterpriseSales = lazyPage(() => import("./pages/EnterpriseSales"));
const Precios = lazyPage(() => import("./pages/Precios"));
const PreguntasFrecuentes = lazyPage(() => import("./pages/PreguntasFrecuentes"));
const Funciones = lazyPage(() => import("./pages/Funciones"));
const CatalogoPorWhatsapp = lazyPage(() => import("./pages/CatalogoPorWhatsapp"));
const CatalogoDigital = lazyPage(() => import("./pages/CatalogoDigital"));
const CrearCatalogoOnlineGratis = lazyPage(() => import("./pages/CrearCatalogoOnlineGratis"));
const CatalogoParaTiendasDeRopa = lazyPage(() => import("./pages/CatalogoParaTiendasDeRopa"));
const MenuDigitalRestaurantes = lazyPage(() => import("./pages/MenuDigitalRestaurantes"));
const QuitaFondoFotosProducto = lazyPage(() => import("./pages/QuitaFondoFotosProducto"));
const Blog = lazyPage(() => import("./pages/Blog"));
const BlogArticle = lazyPage(() => import("./pages/BlogArticle"));
const NotFound = lazyPage(() => import("./pages/NotFound"));

export const ROUTE_PRELOADS: [RegExp, () => Promise<unknown>][] = [
  [/^\/blog(\/[^/]+)?\/?$/, Blog.preload],
  [/^\/blog\/[^/]+\/[^/]+/, BlogArticle.preload],
  [/^\/privacy-policy/, PrivacyPolicy.preload],
  [/^\/terms-of-service/, TermsOfService.preload],
  [/^\/data-deletion/, DataDeletion.preload],
  [/^\/o\//, OrderRedirect.preload],
  [/^\/r\/plan\//, PlanRedirect.preload],
  [/^\/r\//, AdminRedirect.preload],
  [/^\/ventas/, EnterpriseSales.preload],
  [/^\/pricing/, Precios.preload],
  [/^\/faq/, PreguntasFrecuentes.preload],
  [/^\/features/, Funciones.preload],
  [/^\/catalogo-por-whatsapp/, CatalogoPorWhatsapp.preload],
  [/^\/catalogo-digital/, CatalogoDigital.preload],
  [/^\/crear-catalogo-online-gratis/, CrearCatalogoOnlineGratis.preload],
  [/^\/catalogo-para-tiendas-de-ropa/, CatalogoParaTiendasDeRopa.preload],
  [/^\/menu-digital-para-restaurantes/, MenuDigitalRestaurantes.preload],
  [/^\/quita-fondo-de-fotos-de-producto/, QuitaFondoFotosProducto.preload],
];

const queryClient = new QueryClient();

const App = () => {
  useEffect(() => {
    captureReferralFromUrl();
    captureAttributionFromUrl();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <Analytics />
        <SmartAppBanner />
        <BrowserRouter>
          <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:category" element={<Blog />} />
            <Route path="/blog/:category/:slug" element={<BlogArticle />} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            <Route path="/terms-of-service" element={<TermsOfService />} />
            <Route path="/data-deletion" element={<DataDeletion />} />
            <Route path="/o/:orderId" element={<OrderRedirect />} />
            <Route path="/r/plan/:slug" element={<PlanRedirect />} />
            <Route path="/r/productos/:slug" element={<AdminRedirect to="/admin/products/create" label="Abriendo tu catálogo…" />} />
            <Route path="/r/whatsapp/:slug" element={<AdminRedirect to="/admin/catalog/edit" label="Abriendo la configuración de tu catálogo…" />} />
            <Route path="/r/compartir/:slug" element={<AdminRedirect to="" label="Abriendo tu catálogo…" />} />
            <Route path="/ventas" element={<EnterpriseSales />} />
            <Route path="/pricing" element={<Precios />} />
            <Route path="/faq" element={<PreguntasFrecuentes />} />
            <Route path="/features" element={<Funciones />} />
            <Route path="/catalogo-por-whatsapp" element={<CatalogoPorWhatsapp />} />
            <Route path="/catalogo-digital" element={<CatalogoDigital />} />
            <Route path="/crear-catalogo-online-gratis" element={<CrearCatalogoOnlineGratis />} />
            <Route path="/catalogo-para-tiendas-de-ropa" element={<CatalogoParaTiendasDeRopa />} />
            <Route path="/menu-digital-para-restaurantes" element={<MenuDigitalRestaurantes />} />
            <Route path="/quita-fondo-de-fotos-de-producto" element={<QuitaFondoFotosProducto />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
