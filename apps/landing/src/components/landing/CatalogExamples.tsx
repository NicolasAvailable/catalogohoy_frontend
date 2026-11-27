import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play } from "lucide-react";

const stores = [
  { slug: "comercializadora-ds", name: "Comercializadora DS", sector: "Moda mayorista" },
  { slug: "delineat-ve", name: "Delineat.ve", sector: "Belleza" },
  { slug: "rpm-racing", name: "RPM Racing", sector: "Motociclismo" },
  { slug: "bethel-collection", name: "Bethel Collection", sector: "Joyería" },
  { slug: "a1-caraudio", name: "A1 Caraudio", sector: "Audio" },
];

const brands = [...stores.map(store => store.name), "Detalles CECY", "Luana Store", "Librería Tauro", "Dulce Bella Store", "A Toda Escala"];

export default function CatalogExamples() {
  const [paused, setPaused] = useState(false);
  const gallery = useRef<HTMLDivElement>(null);
  function shift(direction: number) {
    const rail = gallery.current;
    if (!rail) return;
    const items = Array.from(rail.children) as HTMLElement[];
    const current = items.findIndex(item => item.offsetLeft >= rail.scrollLeft - 1);
    const atEnd = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2;
    const next = direction > 0 && atEnd ? 0 : (Math.max(current, 0) + direction + items.length) % items.length;
    rail.scrollTo({ left: items[next].offsetLeft });
  }
  return (
    <section className="catalog-examples" aria-labelledby="examples-title">
      <div className="brand-band">
        <div className="brand-mask">
          <div className="brand-track" style={{ animationPlayState: paused ? "paused" : undefined }}>
            {[false, true].map(copy => <ul key={String(copy)} aria-hidden={copy || undefined} aria-label="Empresas que usan CatalogoHoy">
              {brands.map(name => <li key={name}>{name}</li>)}
            </ul>)}
          </div>
        </div>
        <button className="brand-pause" aria-label={paused ? "Reanudar cinta de marcas" : "Pausar cinta de marcas"} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
      </div>
      <h2 id="examples-title">Ya has visto nuestros catálogos.<br /><em>Quizá sin saberlo.</em></h2>
      <div className="phone-gallery" ref={gallery} aria-label="Catálogos de clientes">
        {stores.map(store => <a key={store.slug} href={`https://${store.slug}.catalogohoy.com/`}>
          <div className="phone-frame"><img loading="lazy" src={`/${store.slug}.webp`} alt={`Portada del catálogo de ${store.name}`} width="630" height="1185" /></div>
          <div className="phone-label"><span>{store.sector}</span><strong>{store.name} <ArrowUpRight size={16} /></strong></div>
        </a>)}
      </div>
      <div className="gallery-controls">
        <button aria-label="Ver catálogo anterior" onClick={() => shift(-1)}><ArrowLeft size={18} /></button>
        <button aria-label="Ver siguiente catálogo" onClick={() => shift(1)}><ArrowRight size={18} /></button>
      </div>
    </section>
  );
}
