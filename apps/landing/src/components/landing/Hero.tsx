import { useFeaturedCatalogs } from "@/lib/featured-catalogs";
import { useEffect, useRef } from "react";
import { ArrowRight, Play } from "lucide-react";

function DemoPhone() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      if (motion.matches) video.pause();
      else void video.play().catch(() => {});
    };
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);
  return (
    <figure className="demo-phone">
      <video ref={ref} muted playsInline loop controls preload="metadata"
        width="352" height="590" poster="/comercializadora-ds.webp"
        aria-label="Compra en Comercializadora DS, desde la selección de una gorra hasta el resumen del pedido"
        src="/demo-pedido-ds.mp4" />
      <figcaption><a href="https://comercializadora-ds.catalogohoy.com/">Visitar Comercializadora DS <ArrowRight size={14} /></a></figcaption>
    </figure>
  );
}

function BusinessProof() {
  const { data: stores } = useFeaturedCatalogs();
  return (
    <div className="business-proof">
      <div className="proof-logos" aria-hidden="true">
        {stores?.slice(0, 4).map(store => <img key={store.slug} src={`/brands/${store.slug}.webp`} alt="" width="32" height="32" />)}
      </div>
      <p>Más de <strong>5.000 negocios</strong> ya usan CatalogoHoy</p>
    </div>
  );
}

const Hero = () => (
  <section className="catalog-hero" aria-labelledby="hero-title">
    <div className="catalog-spread">
      <div className="catalog-intro">
        <h1 id="hero-title" className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl md:text-6xl xl:text-[4.2rem]">Crea tu catálogo<br />digital en <span className="text-primary">minutos</span></h1>
        <p>Reúne tus productos en un enlace. Tus clientes eligen lo que quieren y tú recibes su pedido por WhatsApp.</p>
        <div className="hero-actions">
          <a className="catalog-primary" href="https://auth.catalogohoy.com/signup">Comenzar gratis <ArrowRight size={18} /></a>
          <a className="catalog-secondary" href="#how-it-works"><Play size={15} /> Ver cómo funciona</a>
        </div>
      </div>
      <DemoPhone />
      <BusinessProof />
    </div>
  </section>
);

export default Hero;
