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
  {
    id: 'catalog',
    path: '/admin/catalog/edit',
    version: 1,
    steps: [
      {
        title: 'Elige el estilo de tu catálogo',
        description:
          'En "Tema" escoges una plantilla y tu color principal. La vista previa de la derecha cambia al instante.',
        video: clip('catalog', 1),
        helpArticle: 'personalizar-diseno',
      },
      {
        title: 'Míralo como lo ven tus clientes',
        description:
          'Cambia entre "Móvil" y "Escritorio" para revisar tu catálogo antes de publicar los cambios.',
        video: clip('catalog', 2),
        helpArticle: 'mostrar-ocultar-secciones',
      },
      {
        title: 'Decide cómo te compran',
        description:
          'En "Checkout" eliges qué datos pide el pedido, tus métodos de pago y de envío. Al terminar, toca "Guardar cambios".',
        video: clip('catalog', 3),
        helpArticle: 'agregar-metodo-de-pago',
      },
    ],
  },
  {
    id: 'expenses',
    path: '/admin/expenses',
    version: 1,
    steps: [
      {
        title: 'Anota cada gasto o factura',
        description:
          'Toca "Registrar gasto", escribe el proveedor y el monto, y adjunta la foto o el PDF de la factura.',
        video: clip('expenses', 1),
      },
      {
        title: 'Sabe lo que pagaste y lo que debes',
        description:
          'Arriba ves lo gastado en el mes, lo pagado y lo que falta por pagar. Filtra por estado para ver solo lo pendiente.',
        video: clip('expenses', 2),
      },
    ],
  },
  {
    id: 'sellers',
    path: '/admin/sellers',
    version: 1,
    steps: [
      {
        title: 'Dale a cada vendedor su link',
        description:
          'Agrega un vendedor y le damos un link propio de tu catálogo. Lo que se venda por ese link queda a su nombre.',
        video: clip('sellers', 1),
      },
      {
        title: 'Las comisiones se calculan solas',
        description:
          'Cada mes ves cuánto vendió cada uno y cuánto le toca. Cuando le pagues, márcalo como pagado.',
        video: clip('sellers', 2),
      },
    ],
  },
  {
    id: 'reports',
    path: '/admin/reports',
    version: 1,
    steps: [
      {
        title: 'Arma un reporte en segundos',
        description:
          'Elige una plantilla o el periodo y lo que quieres incluir: ventas, órdenes, productos más vendidos y clientes.',
        video: clip('reports', 1),
      },
      {
        title: 'Compártelo o descárgalo',
        description:
          'Cada reporte queda guardado aquí. Con el botón de compartir copias su link para mandarlo, y al abrirlo lo descargas en PDF con tu logo.',
        video: clip('reports', 2),
      },
    ],
  },
  {
    id: 'teams',
    path: '/admin/teams',
    version: 1,
    steps: [
      {
        title: 'Invita a tu equipo',
        description:
          'Agrega a cada persona con su correo y elige a qué secciones puede entrar y qué puede cambiar.',
        video: clip('teams', 1),
        helpArticle: 'invitar-miembro',
      },
      {
        title: 'Mira quién hizo cada cambio',
        description:
          'En "Historial" ves quién cambió un precio, el stock o una orden, y cuándo lo hizo.',
        video: clip('teams', 2),
        helpArticle: 'permisos-por-modulo',
      },
    ],
  },
  {
    id: 'analytics',
    path: '/admin/analytics',
    version: 1,
    steps: [
      {
        title: 'Mira cuántos visitan tu catálogo',
        description:
          'Ve las visitas de hoy, del mes o del año, y cuántas personas distintas entraron a ver tus productos.',
        video: clip('analytics', 1),
      },
      {
        title: 'Descubre cuándo te visitan',
        description:
          'En "Horas activas" ves los días y horas con más visitas: el mejor momento para publicar y responder.',
        video: clip('analytics', 2),
      },
    ],
  },
  {
    id: 'referrals',
    path: '/admin/referrals',
    version: 1,
    steps: [
      {
        title: 'Recomienda CatalogoHoy y gana',
        description:
          'Comparte tu link. Por cada tienda que se registre y pague su plan, ganas el 15% de cada pago mientras siga pagando.',
        video: clip('referrals', 1),
        helpArticle: 'como-funciona-el-programa',
      },
      {
        title: 'Retira tu dinero',
        description:
          'Cuando tengas saldo disponible, toca "Retirar dinero" y te lo pagamos en bolívares por Pago Móvil.',
        video: clip('referrals', 2),
      },
    ],
  },
  {
    id: 'home',
    path: '/admin',
    version: 1,
    steps: [
      {
        title: 'Tu panel de inicio',
        description:
          'Aquí ves los pasos que te faltan para dejar lista tu tienda. Cada botón te lleva directo a configurarlo.',
        video: clip('home', 1),
        helpArticle: 'conocer-el-panel',
      },
      {
        title: 'Atajos a lo que más usas',
        description:
          'Más abajo ves tus ventas, el link para compartir tu catálogo y atajos a cada herramienta. En el menú de la izquierda están todas las secciones.',
        video: clip('home', 2),
        helpArticle: 'conocer-el-panel',
      },
    ],
  },
  {
    id: 'chat',
    path: '/admin/chat/conversations',
    version: 1,
    steps: [
      {
        title: 'Todos tus chats en un solo lugar',
        description:
          'Responde WhatsApp, Instagram, TikTok y Messenger desde una sola bandeja, con los pedidos de cada cliente al lado.',
        video: clip('chat', 1),
      },
      {
        title: 'Conecta tus canales',
        description:
          'Toca "Configurar Chat" y conecta cada red con un clic. Viene incluido en el plan Avanzado.',
        video: clip('chat', 2),
      },
    ],
  },
  {
    id: 'pos',
    path: '/admin/pos',
    version: 1,
    steps: [
      {
        title: 'Vende en tu local',
        description:
          'Busca o escanea el producto, súmalo al carrito y cobra. El stock se descuenta solo, igual que en el catálogo.',
        video: clip('pos', 1),
      },
      {
        title: 'Cobra como quieras',
        description:
          'Elige el método de pago, aplica descuentos y lleva la caja del día con todos sus movimientos. Viene en el plan Avanzado.',
        video: clip('pos', 2),
      },
    ],
  },
  {
    id: 'meta',
    path: '/admin/meta',
    version: 1,
    steps: [
      {
        title: 'Tu catálogo en Instagram y Facebook',
        description:
          'Conecta tu cuenta de Meta una sola vez y tus productos se publican y se mantienen al día solos.',
        video: clip('meta', 1),
      },
      {
        title: 'Etiqueta productos y mide tus ventas',
        description:
          'Etiqueta productos en tus publicaciones y mide las visitas y compras con el Píxel, sin configurar nada.',
        video: clip('meta', 2),
      },
    ],
  },
  {
    id: 'whatsapp-bot',
    path: '/admin/whatsapp-bot',
    version: 1,
    steps: [
      {
        title: 'Maneja tu tienda por WhatsApp',
        description:
          'Escríbele al asistente desde tu WhatsApp: pregúntale por el stock, cambia precios o crea productos con tus palabras.',
        video: clip('whatsapp-bot', 1),
      },
      {
        title: 'Conecta tu número',
        description:
          'Toca "Conectar otro número" y te damos un código para mandarlo por WhatsApp. Aquí ves cada conversación y los créditos que usa.',
        video: clip('whatsapp-bot', 2),
      },
    ],
  },
  {
    id: 'profile',
    path: '/admin/profile',
    version: 1,
    steps: [
      {
        title: 'Tu cuenta',
        description:
          'En "General" cambias tus datos y tu contraseña. En "Suscripción" ves tu plan y tus pagos.',
        video: clip('profile', 1),
        helpArticle: 'mi-perfil',
      },
      {
        title: 'Avisos, dominio y API',
        description:
          'En "Notificaciones" eliges qué correos recibir, en "Dominio" usas tu propio dominio y en "API" conectas otras apps.',
        video: clip('profile', 2),
        helpArticle: 'dominio-personalizado',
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
