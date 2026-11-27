import { ArrowRight, Play } from "lucide-react";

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
        <small>Más de 5.000 negocios ya usan CatalogoHoy</small>
      </div>
      <figure className="catalog-portrait">
        <img src="/hero-catalog.webp" alt="Modelo mostrando el catálogo de Comercializadora DS en su teléfono" fetchPriority="high" width="900" height="889" />
        <figcaption><span>Comercializadora DS</span><a href="https://comercializadora-ds.catalogohoy.com/">Visitar catálogo <ArrowRight size={16} /></a></figcaption>
      </figure>
    </div>
  </section>
);

export default Hero;
