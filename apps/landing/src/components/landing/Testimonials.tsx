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
  | "CL"
  | "HN";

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
  HN: { flag: "🇭🇳", name: "Honduras" },
};

// Clientes reales con plan activo. Logo y nombre salen de sus tiendas en
// CatalogoHoy. Las citas son palabras de los propios clientes en el soporte
// por WhatsApp (solo con ortografía corregida y recortes); no se publica una
// tienda sin comentario real.
const testimonials: {
  name: string;
  country: Country;
  slug: string;
  sector: string;
  products: string;
  quote?: string;
}[] = [
  { slug: "multparts-the-store", name: "Multiparts The Store", country: "VE", sector: "Repuestos y accesorios", products: "Más de 300 productos",
    quote: "Me ha servido un montón. Y la atención al cliente es primordial: de verdad le oyen al cliente y le dan solución." },
  { slug: "raiso-tech", name: "Raiso Tech", country: "VE", sector: "Accesorios para iPhone", products: "Catálogo con plan Avanzado",
    quote: "De verdad que estoy muy conforme con su sistema y, sobre todo, con su disponibilidad de mejora." },
  { slug: "luana-store", name: "Luana Store", country: "GT", sector: "Manicura", products: "Más de 380 productos",
    quote: "Organizar todo mi inventario fue facilísimo. Mis clientes encuentran lo que buscan en segundos." },
  { slug: "carros-colombia-rc", name: "Carros Colombia RC", country: "CO", sector: "Carros a control remoto", products: "Más de 140 productos",
    quote: "Son muy eficientes. Los voy a recomendar a todas las personas que necesiten un catálogo." },
  { slug: "tucotillon", name: "Tu Cotillón", country: "VE", sector: "Cotillón y fiestas", products: "Más de 100 productos",
    quote: "¡Súper chévere! Me ha ayudado un montón con el trabajo." },
  { slug: "a1-caraudio", name: "A1 CarAudio", country: "VE", sector: "Audio para carros", products: "Más de 400 productos",
    quote: "Tener todos mis productos organizados en un solo enlace me cambió la forma de vender." },
  { slug: "thesleekfit", name: "The Sleek Fit", country: "HN", sector: "Ropa", products: "Catálogo con plan Pro",
    quote: "Muchísimas gracias, excelente plataforma y atención." },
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
      className="py-16 md:py-20 bg-background overflow-hidden"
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
