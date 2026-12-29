/** Contenido de la bienvenida de la app. Las tiendas son las que ya publica
 *  catalogohoy.com (rama `landing`); si allá se quita una tienda, quitarla
 *  también acá. Imágenes en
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
  { id: 'asistente', text: 'Arma tu catálogo hablando con IA en WhatsApp.' },
  { id: 'pedidos', text: 'Recibe pedidos por WhatsApp.' },
  { id: 'productos', text: 'Crea tus productos por unidad y al mayor.' },
  { id: 'pos', text: 'Cobra en tu local con el punto de venta.' },
  { id: 'metricas', text: 'Mira cómo crece tu negocio.' },
  { id: 'clientes', text: 'Todos tus clientes en un solo lugar.' },
] as const;

/** Datos de ejemplo de las pantallas dibujadas (no son de ningún cliente). */
export const SHOP_NAME = 'Gorras del Sur';

export const ORDERS = [
  { id: 128, name: 'María Pérez', phone: '+58 412 555 0101', status: 'Pendiente', image: 1, qty: 2, product: 'Gorra Ranch', total: 30, payment: 'Zelle' },
  { id: 127, name: 'Carlos Gómez', phone: '+58 414 555 0102', status: 'Completada', image: 2, qty: 1, product: 'Gorra Derby', total: 18, payment: 'Efectivo' },
  { id: 126, name: 'Ana Rodríguez', phone: '+58 424 555 0103', status: 'Completada', image: 3, qty: 3, product: 'Gorra Toro', total: 49.5, payment: 'Zelle' },
];

/** Precio por unidad según la cantidad (venta al mayor). */
export const TIERS = [
  { label: 'Desde 6 unidades', price: 13 },
  { label: 'Desde 12 unidades', price: 11 },
];

export const SALE = [
  { image: 1, name: 'Gorra Ranch', qty: 2, price: 15 },
  { image: 2, name: 'Gorra Derby', qty: 1, price: 18 },
  { image: 3, name: 'Gorra Toro', qty: 1, price: 16.5 },
];

export const KPIS = [
  { label: 'Facturación', value: 1840, money: true, change: 26 },
  { label: 'Órdenes', value: 64, money: false, change: 18 },
];

/** Alto de cada barra de "Ventas por día", en %. */
export const SALES_BY_DAY = [28, 40, 34, 52, 45, 60, 48, 66, 58, 74, 62, 80, 71, 88, 78, 100];

export const CLIENTS = [
  { name: 'María Pérez', phone: '+58 412 555 0101', orders: 6, total: 135 },
  { name: 'Carlos Gómez', phone: '+58 414 555 0102', orders: 5, total: 98.5 },
  { name: 'Ana Rodríguez', phone: '+58 424 555 0103', orders: 4, total: 82 },
  { name: 'Luis Herrera', phone: '+58 416 555 0104', orders: 3, total: 61 },
];
