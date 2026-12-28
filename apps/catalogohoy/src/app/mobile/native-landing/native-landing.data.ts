/** Contenido de la bienvenida de la app. Las tiendas son las que ya publica
 *  catalogohoy.com (rama `landing`) y las fotos de fondo son las de su blog; si
 *  allá se quita una tienda, quitarla también acá. Imágenes en
 *  `public/images/bienvenida`. */
export const FEATURED_STORES = [
  'comercializadora-ds',
  'delineat-ve',
  'carneando',
  'woman-boutique',
  'a1-caraudio',
  'luana-store',
  'fabimar',
  'bethel-collection',
];

export const SLIDES = [
  { id: 'catalogo', text: 'Crea tu catálogo digital en minutos.' },
  { id: 'pedidos', text: 'Recibe pedidos por WhatsApp.' },
  { id: 'pos', text: 'Cobra en tu local con el punto de venta.' },
  { id: 'metricas', text: 'Mira cómo crece tu negocio.' },
  { id: 'clientes', text: 'Más de 5.000 negocios ya usan CatalogoHoy.' },
] as const;

/** Datos de ejemplo de las pantallas dibujadas (no son de ningún cliente). */
export const ORDERS = [
  { name: 'María Pérez', items: 3, total: '$45.00', status: 'Pendiente' },
  { name: 'Carlos Gómez', items: 1, total: '$15.00', status: 'Completada' },
  { name: 'Ana Rodríguez', items: 5, total: '$82.50', status: 'Completada' },
  { name: 'Luis Herrera', items: 2, total: '$30.00', status: 'Completada' },
  { name: 'Sofía Morales', items: 4, total: '$61.00', status: 'Completada' },
];

export const SALE = [
  { image: 1, name: 'Gorra Ranch', qty: 2, total: '$30.00' },
  { image: 2, name: 'Gorra Derby', qty: 1, total: '$18.00' },
  { image: 3, name: 'Gorra Toro', qty: 1, total: '$16.50' },
  { image: 4, name: 'Gorra Campo', qty: 1, total: '$17.50' },
];
