import { useActiveStores } from "@/lib/featured-catalogs";
import { Star } from "lucide-react";
import { motion } from "framer-motion";

type Country =
  | "VE"
  | "EC"
  | "MX"
  | "CO"
  | "AR"
  | "PE"
  | "DO"
  | "GT"
  | "BO"
  | "CL";

const COUNTRY: Record<Country, { flag: string; name: string }> = {
  VE: { flag: "🇻🇪", name: "Venezuela" },
  EC: { flag: "🇪🇨", name: "Ecuador" },
  MX: { flag: "🇲🇽", name: "México" },
  CO: { flag: "🇨🇴", name: "Colombia" },
  AR: { flag: "🇦🇷", name: "Argentina" },
  PE: { flag: "🇵🇪", name: "Perú" },
  DO: { flag: "🇩🇴", name: "Rep. Dominicana" },
  GT: { flag: "🇬🇹", name: "Guatemala" },
  BO: { flag: "🇧🇴", name: "Bolivia" },
  CL: { flag: "🇨🇱", name: "Chile" },
};

// Clientes reales con plan activo. Logo y nombre salen de sus tiendas en
// CatalogoHoy. Solo se muestra una cita cuando el cliente la dio; las demás
// tarjetas muestran datos reales de su catálogo (rubro y tamaño).
const testimonials: {
  name: string;
  country: Country;
  slug: string;
  sector: string;
  products: string;
  quote?: string;
}[] = [
  { slug: "luana-store", name: "Luana Store", country: "GT", sector: "Manicura", products: "Más de 380 productos",
    quote: "Organizar todo mi inventario fue facilísimo. Mis clientes encuentran lo que buscan en segundos." },
  { slug: "a1-caraudio", name: "A1 CarAudio", country: "VE", sector: "Audio para carros", products: "Más de 400 productos",
    quote: "Tener todos mis productos organizados en un solo enlace me cambió la forma de vender." },
  { slug: "distribuidoramotofox", name: "Distribuidora Motofox", country: "VE", sector: "Repuestos de moto", products: "Más de 800 productos" },
  { slug: "raiso-tech", name: "Raiso Tech", country: "VE", sector: "Tecnología", products: "Catálogo con plan Avanzado" },
  { slug: "multparts-the-store", name: "Multiparts The Store", country: "VE", sector: "Repuestos y accesorios", products: "Más de 300 productos" },
  { slug: "woman-boutique", name: "Woman Boutique", country: "MX", sector: "Moda y calzado", products: "Más de 390 productos" },
  { slug: "bethel-collection", name: "Bethel Collection", country: "BO", sector: "Joyería", products: "Más de 350 productos" },
  { slug: "evania", name: "Evania", country: "VE", sector: "Belleza", products: "Más de 180 productos" },
  { slug: "delineat-ve", name: "Delineat.ve", country: "VE", sector: "Belleza", products: "Más de 250 productos" },
  { slug: "barinas-parfum", name: "Barinas Parfum", country: "VE", sector: "Perfumería", products: "Más de 190 productos" },
];

const TestimonialCard = ({
  t,
}: {
  t: (typeof testimonials)[number];
}) => {
  const c = COUNTRY[t.country];
  return (
    <div className="mr-5 sm:mr-6 w-[82vw] sm:w-[360px] shrink-0">
      <div className="h-full flex flex-col rounded-2xl border border-border/60 bg-white p-7 shadow-sm">
        {t.quote ? (
          <>
            <div className="flex gap-0.5 mb-4 text-primary">
              {Array.from({ length: 5 }).map((_, s) => (
                <Star key={s} className="h-4 w-4 fill-current" strokeWidth={0} />
              ))}
            </div>
            <p className="text-foreground/90 text-base leading-relaxed flex-1">
              “{t.quote}”
            </p>
          </>
        ) : (
          <div className="flex-1">
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">{t.sector}</p>
            <p className="mt-3 font-display text-2xl font-bold leading-snug text-foreground">{t.products}</p>
            <a href={`https://${t.slug}.catalogohoy.com/`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-muted-foreground hover:text-foreground">{t.slug}.catalogohoy.com ↗</a>
          </div>
        )}
        <div className="mt-6 flex items-center gap-3">
          <img
            src={`/brands/${t.slug}.webp`}
            alt={t.name}
            loading="lazy"
            className="w-11 h-11 rounded-full object-cover border border-border/60 shrink-0 bg-white"
          />
          <div className="min-w-0">
            <p className="font-semibold text-foreground truncate">{t.name}</p>
            <p className="text-sm text-muted-foreground">
              <span aria-hidden="true">{c.flag}</span> {c.name}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

const Testimonials = () => {
  // Duplicate the list so the track can loop seamlessly (translateX -50%).
  const { data: activeSlugs } = useActiveStores(testimonials.map(t => t.slug));
  const active = testimonials.filter(t => activeSlugs?.has(t.slug));
  if (!active.length) return null;
  // Repite la lista hasta cubrir pantallas anchas y la duplica para el loop.
  const base = Array.from({ length: Math.ceil(8 / active.length) }, () => active).flat();
  const loop = [...base, ...base];

  return (
    <section
      id="testimonios"
      aria-labelledby="testimonials-heading"
      className="py-24 md:py-32 bg-background overflow-hidden"
    >
      <div className="container mx-auto px-6 max-w-6xl mb-12 text-center">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.6 }}
        >
          <p className="text-sm font-semibold text-primary uppercase tracking-wider mb-3">
            Historias reales
          </p>
          <h2
            id="testimonials-heading"
            className="font-display font-extrabold text-3xl md:text-4xl lg:text-5xl text-foreground leading-tight"
          >
            Lo que dicen <span className="text-primary">nuestros clientes</span>
          </h2>
          <p className="mt-4 text-muted-foreground text-lg max-w-xl mx-auto">
            Negocios reales que ya venden más y trabajan menos con CatalogoHoy.
          </p>
        </motion.div>
      </div>

      {/* Full-width auto-scrolling marquee (no controls). Pauses on hover.
          Edges fade out with a horizontal mask. */}
      <div
        className="relative w-full overflow-hidden py-2 testimonials-marquee"
        style={{
          WebkitMaskImage:
            "linear-gradient(to right, transparent, #000 6%, #000 94%, transparent)",
          maskImage:
            "linear-gradient(to right, transparent, #000 6%, #000 94%, transparent)",
        }}
      >
        <div className="testimonials-track flex w-max items-stretch">
          {loop.map((t, i) => (
            <TestimonialCard key={i} t={t} />
          ))}
        </div>
      </div>

      <style>{`
        @keyframes testimonials-scroll {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
        .testimonials-track {
          animation: testimonials-scroll 60s linear infinite;
        }
        .testimonials-marquee:hover .testimonials-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .testimonials-track { animation: none; }
        }
      `}</style>
    </section>
  );
};

export default Testimonials;
