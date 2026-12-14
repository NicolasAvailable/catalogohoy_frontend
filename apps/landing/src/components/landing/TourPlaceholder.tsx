// ─── Poster del tour del home ────────────────────────────────────────────────
// Lo que se ve mientras llega el chunk de ProductTour (fallback de Suspense):
// el mismo marco de teléfono y los mismos chips, con el primer cuadro del
// recorrido como imagen (public/tour/poster.webp, captura de la escena a los
// 0,48 s). scripts/prerender-pages.mjs escribe este mismo HTML en el index.html
// del home, así que desde el primer paint (antes del JS) ya se ve el catálogo
// completo y nada salta. Si cambias el marcado, cámbialo también allá.
export const TOUR_POSTER = "/tour/poster.webp";
export const TOUR_STEP_LABELS = ["Catálogo", "Producto", "Carrito", "Checkout", "Pedido por WhatsApp"];

const TourPlaceholder = () => (
  <section className="tour-section" aria-hidden="true">
    <div className="tour-stage">
      <div className="tour-phone">
        <div className="tour-notch" />
        <div className="tour-screen">
          <img className="tour-poster" src={TOUR_POSTER} width={280} height={600} alt="" />
        </div>
      </div>
    </div>
    <div className="tour-tabs">
      {TOUR_STEP_LABELS.map((label, i) => (
        <span key={label} className={`tour-tab tour-tab-static${i === 0 ? " is-active" : ""}`}>
          {label}
        </span>
      ))}
    </div>
  </section>
);

export default TourPlaceholder;
