import { useFeaturedCatalogs } from "@/lib/featured-catalogs";
import { ArrowRight, Play } from "lucide-react";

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
      <BusinessProof />
    </div>
  </section>
);

export default Hero;
