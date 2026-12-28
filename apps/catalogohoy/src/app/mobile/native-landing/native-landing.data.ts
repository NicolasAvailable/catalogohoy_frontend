/** Contenido de la bienvenida de la app. Tiendas, sectores y testimonios son los
 *  mismos que ya publica catalogohoy.com (rama `landing`): si allá se quita uno,
 *  quitarlo también acá. Capturas en `public/images/bienvenida`. */
export interface FeaturedStore {
  slug: string;
  name: string;
  sector: string;
}

export const FEATURED_STORES: FeaturedStore[] = [
  { slug: 'comercializadora-ds', name: 'Comercializadora DS', sector: 'Moda mayorista' },
  { slug: 'delineat-ve', name: 'Delineat.ve', sector: 'Belleza' },
  { slug: 'carneando', name: 'Carneando', sector: 'Carnicería' },
  { slug: 'woman-boutique', name: 'Woman Boutique', sector: 'Moda y calzado' },
  { slug: 'a1-caraudio', name: 'A1 Caraudio', sector: 'Audio' },
  { slug: 'luana-store', name: 'Luana Store', sector: 'Manicura' },
  { slug: 'fabimar', name: 'Fabimar', sector: 'Pescados y mariscos' },
  { slug: 'bethel-collection', name: 'Bethel Collection', sector: 'Joyería' },
];

export const FEATURES = [
  { icon: 'palette', title: 'Un catálogo con tu marca', text: 'Tu logo, tus colores y tu propio enlace para compartir.' },
  { icon: 'message-circle', title: 'Pedidos por WhatsApp', text: 'Tu cliente elige, arma su pedido y te llega completo.' },
  { icon: 'package', title: 'Productos e inventario', text: 'Precios, fotos, tallas y existencias siempre al día.' },
  { icon: 'scan-barcode', title: 'Punto de venta', text: 'Cobra en tu local y escanea códigos con la cámara.' },
  { icon: 'users', title: 'Tus clientes en un lugar', text: 'Quién te compra, cuánto y qué te falta por cobrar.' },
  { icon: 'sparkles', title: 'Ayuda con IA', text: 'Mejora las fotos y descripciones de tus productos.' },
];

export const STEPS = [
  { image: 'paso-catalogo', title: 'Crea tu catálogo', text: 'Sube tus productos y ponle tu logo y tus colores.' },
  { image: 'paso-compartir', title: 'Comparte tu enlace', text: 'Ponlo en tus redes. Tus clientes lo abren y arman su pedido solos.' },
  { image: 'paso-atender', title: 'Recibe y atiende', text: 'La orden te llega a tu WhatsApp y a la app.' },
];

/** Citas reales de clientes: no se traducen. */
export const TESTIMONIALS = [
  { slug: 'multparts-the-store', name: 'Multiparts The Store', place: 'Venezuela', quote: 'Me ha servido un montón. Y la atención al cliente es primordial: de verdad le oyen al cliente y le dan solución.' },
  { slug: 'raiso-tech', name: 'Raiso Tech', place: 'Venezuela', quote: 'De verdad que estoy muy conforme con su sistema y, sobre todo, con su disponibilidad de mejora.' },
  { slug: 'carros-colombia-rc', name: 'Carros Colombia RC', place: 'Colombia', quote: 'Son muy eficientes. Los voy a recomendar a todas las personas que necesiten un catálogo.' },
  { slug: 'tucotillon', name: 'Tu Cotillón', place: 'Venezuela', quote: '¡Súper chévere! Me ha ayudado un montón con el trabajo.' },
];
