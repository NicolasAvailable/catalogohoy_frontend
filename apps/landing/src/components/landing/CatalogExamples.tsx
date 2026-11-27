import { ArrowUpRight } from "lucide-react";

const stores = [
  { slug: "comercializadora-ds", name: "Comercializadora DS", sector: "Moda mayorista" },
  { slug: "delineat-ve", name: "Delineat.ve", sector: "Belleza" },
  { slug: "rpm-racing", name: "RPM Racing", sector: "Motociclismo" },
  { slug: "bethel-collection", name: "Bethel Collection", sector: "Joyería" },
  { slug: "a1-caraudio", name: "A1 Caraudio", sector: "Audio" },
  { slug: "luana-store", name: "Luana Store", sector: "Manicura" },
  { slug: "a-toda-escala-chile", name: "A Toda Escala", sector: "Coleccionables" },
  { slug: "libreria-tauro", name: "Librería Tauro", sector: "Libros y papelería" },
  { slug: "newcrown", name: "New Crown GL", sector: "Moda masculina" },
];

const brands = [
  ["new-crown-gl", "New Crown GL"], ["libreria-tauro", "Librería Tauro"],
  ["dulce-bella-store", "Dulce Bella Store"], ["detalles-cecy", "Detalles CECY"],
  ["positivas", "Positivas"], ["regala-siempre-amor", "Regala Siempre Amor"],
  ["glory-fragance", "Glory Fragance"], ["luana-store", "Luana Store"],
  ["a1-caraudio", "A1 Caraudio"], ["caleb-accesorios", "Caleb Accesorios"],
  ["a-toda-escala", "A Toda Escala"],
];

export default function CatalogExamples() {
  return (
    <section className="catalog-examples" aria-labelledby="examples-title">
      <div className="showcase-mask">
        <div className="showcase-track brand-track">
          {[false, true].map(copy => (
            <ul key={String(copy)} aria-label="Empresas que usan CatalogoHoy" aria-hidden={copy || undefined}>
              {brands.map(([slug, name]) => (
                <li key={slug}><img src={`/brands/${slug}.webp`} alt="" width="64" height="64" /><span>{name}</span></li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <h2 id="examples-title">Ya has visto nuestros catálogos.<br />Quizá sin saberlo.</h2>
      {[stores.slice(0, 5), stores.slice(5)].map((row, index) => (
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
