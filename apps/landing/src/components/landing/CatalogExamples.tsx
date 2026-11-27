import { ArrowUpRight } from "lucide-react";

import { useFeaturedCatalogs } from "@/lib/featured-catalogs";

export default function CatalogExamples() {
  const { data: stores } = useFeaturedCatalogs();
  if (!stores?.length) return null;
  const middle = Math.ceil(stores.length / 2);
  return (
    <section className="catalog-examples" aria-labelledby="examples-title">
      <div className="showcase-mask">
        <div className="showcase-track brand-track">
          {[false, true].map(copy => (
            <ul key={String(copy)} aria-label="Empresas que usan CatalogoHoy" aria-hidden={copy || undefined}>
              {stores.map(({slug, name}) => (
                <li key={slug}><img src={`/brands/${slug}.webp`} alt="" width="64" height="64" /><span>{name}</span></li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <h2 id="examples-title">Ya has visto nuestros catálogos.<br />Quizá sin saberlo.</h2>
      {[stores.slice(0, middle), stores.slice(middle)].filter(row => row.length).map((row, index) => (
        <div className="showcase-mask phone-row" key={index}>
          <div className="showcase-track phone-track">
            {[false, true].map(copy => (
              <ul key={String(copy)} aria-hidden={copy || undefined}>
                {row.map(store => (
                  <li key={store.slug}>
                    <a href={`https://${store.slug}.catalogohoy.com/`} tabIndex={copy ? -1 : undefined}>
                      <div className="phone-frame"><img src={`/${store.slug}.webp`} loading="lazy" alt="" width="630" height="1185" /></div>
                      <div className="phone-label"><span>{store.sector}</span><strong>{store.name}<ArrowUpRight size={15} /></strong></div>
                    </a>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
