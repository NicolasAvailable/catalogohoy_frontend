/**
 * Modales de bienvenida por sección ("¿Cómo funciona?").
 *
 * La primera vez que alguien entra a una de estas secciones del panel se abre
 * un modal corto con 2-3 pasos; cada paso trae un video de pocos segundos
 * (grabado con Playwright sobre la cuenta demo, ver
 * `scripts/section-tours/record-clips.mjs`) que muestra el gesto en la app.
 *
 * Los videos viven en `public/tours/<seccion>/<n>.mp4`. Para cambiar el texto
 * de un paso basta con editar este archivo (y los i18n); para volver a mostrar
 * una sección a todos, subir su `version`.
 */
export interface SectionTourStep {
  title: string;
  description: string;
  /** Ruta pública del clip (mp4, sin audio, en bucle). */
  video: string;
  /** Artículo del centro de ayuda (slug de help.catalogohoy.com/a/<slug>). */
  helpArticle?: string;
}

export interface SectionTour {
  /** Clave estable de la sección; forma parte de la clave de "visto". */
  id: string;
  /** Ruta exacta de la lista (sin query): solo ahí se dispara, no en crear/editar. */
  path: string;
  /** Subirla vuelve a mostrar el modal a todos (p. ej. si cambia la sección). */
  version: number;
  steps: SectionTourStep[];
}

const clip = (section: string, n: number) => `/tours/${section}/${n}.mp4`;

export const SECTION_TOURS: SectionTour[] = [
  {
    id: 'products',
    path: '/admin/products',
    version: 1,
    steps: [
      {
        title: 'Crea tus productos en segundos',
        description:
          'Toca "Crear producto", sube las fotos y ponle precio y stock. Aparece en tu catálogo al guardar.',
        video: clip('products', 1),
        helpArticle: 'crear-producto',
      },
      {
        title: 'Edita muchos productos a la vez',
        description:
          'Con "Edición masiva" cambias precios, stock o nombres como en una hoja de Excel y guardas todo junto.',
        video: clip('products', 2),
        helpArticle: 'precio-y-promocion',
      },
      {
        title: 'Trae tu inventario de una vez',
        description:
          'En "Exportar/Importar" subes tu Excel, Google Sheets o un catálogo en PDF y cargamos todos tus productos de una vez.',
        video: clip('products', 3),
        
      },
    ],
  },
  {
    id: 'orders',
    path: '/admin/orders',
    version: 1,
    steps: [
      {
        title: 'Tus pedidos llegan solos',
        description:
          'Cada compra de tu catálogo entra como una orden en "Pendiente", con el cliente, los productos y el pago.',
        video: clip('orders', 1),
        helpArticle: 'ver-pedidos',
      },
      {
        title: 'Mueve cada orden de estado',
        description:
          'Cámbiale el estado desde la lista a medida que la empacas, la despachas y la cobras. Tu equipo ve el mismo avance.',
        video: clip('orders', 2),
        helpArticle: 'estado-pedido',
      },
      {
        title: 'Registra ventas por fuera del catálogo',
        description:
          'Con "Crear orden manual" anotas las ventas por WhatsApp o en tienda, y el stock se descuenta igual.',
        video: clip('orders', 3),
        helpArticle: 'crear-orden-manual',
      },
    ],
  },
  {
    id: 'categories',
    path: '/admin/categories',
    version: 1,
    steps: [
      {
        title: 'Ordena tu catálogo por categorías',
        description:
          'Crea categorías como "Camisas" o "Ofertas" para que tus clientes encuentren todo más rápido.',
        video: clip('categories', 1),
        helpArticle: 'crear-categoria',
      },
      {
        title: 'Compártelas u ocúltalas',
        description:
          'Con los botones de cada categoría compartes su link directo, la editas o la ocultas del catálogo. Arrástralas para cambiar el orden.',
        video: clip('categories', 2),
        helpArticle: 'ocultar-categoria',
      },
    ],
  },
  {
    id: 'clients',
    path: '/admin/clients',
    version: 1,
    steps: [
      {
        title: 'Tus clientes se guardan solos',
        description:
          'Cada persona que te compra queda aquí con su teléfono y sus pedidos. También puedes crearlos a mano.',
        video: clip('clients', 1),
      },
      {
        title: 'Conoce a cada cliente',
        description:
          'Abre un cliente para ver lo que te ha comprado, ponerle etiquetas y escribirle por WhatsApp.',
        video: clip('clients', 2),
      },
    ],
  },
  {
    id: 'exchange-rates',
    path: '/admin/exchange-rates',
    version: 1,
    steps: [
      {
        title: 'La tasa del día, siempre al día',
        description:
          'Tomamos el dólar y el euro del BCV cada día para mostrar tus precios en bolívares sin que hagas nada.',
        video: clip('exchange-rates', 1),
        helpArticle: 'que-es-la-tasa-del-dia',
      },
      {
        title: 'O fija tu propia tasa',
        description:
          'Si vendes a otra tasa, escríbela en "Tasa personalizada", guárdala y márcala como la activa.',
        video: clip('exchange-rates', 2),
        helpArticle: 'fijar-tasa-personalizada',
      },
    ],
  },
];

/** Clave de "visto" por usuario (tabla `user_announcement_views`). */
export const sectionTourKey = (tour: SectionTour) =>
  `section_tour_${tour.id}_v${tour.version}`;

/** Tour de la URL dada (solo la vista de lista, sin query ni fragmento). */
export const findSectionTour = (url: string): SectionTour | undefined => {
  const path = url.split(/[?#]/)[0].replace(/\/+$/, '');
  return SECTION_TOURS.find((t) => t.path === path);
};
