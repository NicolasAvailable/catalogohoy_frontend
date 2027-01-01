import type { BlogArticle } from "../types";

export const catalogoParaDistribuidorasDeLimpieza2026: BlogArticle = {
  slug: "catalogo-digital-para-distribuidoras-de-productos-de-limpieza-2026",
  category: "por-rubro",
  title: "Catálogo digital para una distribuidora de productos de limpieza (2026)",
  metaTitle: "Distribuidora de productos de limpieza: catálogo 2026",
  metaDescription:
    "Crea el catálogo de tu distribuidora de productos de limpieza: precios por litro, galón y garrafa, fragancias con stock y pedidos por WhatsApp.",
  excerpt:
    "Presentaciones de litro a garrafa, fragancias con su stock, precios por volumen y pedidos de bodegas, condominios y empresas ordenados por WhatsApp.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-08",
  readMinutes: 10,
  coverTitle: "Catálogo para distribuidoras de limpieza",
  coverAccent: "limpieza",
  coverTagline: "Guía por rubro · 2026",
  coverImage: "/blog/tablet-catalogo.jpg",
  keyPoints: [
    "Una distribuidora de productos de limpieza vende el mismo químico en varias presentaciones (litro, galón, garrafa) y fragancias: el catálogo tiene que mostrar el precio y el stock de cada una.",
    "Tiene dos tipos de cliente con hábitos distintos: el revendedor (bodega, ferretería, minimarket) y el institucional (condominio, oficina, restaurante, colegio).",
    "Los precios al por mayor por cantidad premian al cliente que compra por caja o por garrafa sin negociar línea por línea.",
    "La lista se importa desde Excel o PDF con IA y los aumentos de materia prima se aplican en lote por categoría.",
    "El cliente institucional compra todos los meses lo mismo: el historial de pedidos y el crédito con recordatorios sostienen esa recompra.",
  ],
  blocks: [
    {
      type: "p",
      html: "Una <strong>distribuidora de productos de limpieza</strong> vive de pedidos que se repiten: el cloro de la bodega cada semana, el desinfectante del condominio cada mes, el jabón líquido del restaurante cada quince días. El problema es que esos pedidos llegan por audio, por foto de una lista escrita a mano o por una llamada a las 7 de la mañana, y la lista de precios que tiene el cliente casi nunca es la de hoy. Un catálogo digital ordena esa operación: un solo enlace con cada producto, cada presentación, cada fragancia, su precio y su stock, y pedidos que llegan completos a tu WhatsApp. En esta guía vemos cómo armarlo para el rubro, qué funciones importan y cuánto cuesta.",
    },

    { type: "h2", id: "por-que", text: "Qué hace distinta a una distribuidora de productos de limpieza" },
    {
      type: "p",
      html: "Vender limpieza al mayor se parece a vender víveres (producto conocido, margen ajustado, compra frecuente), pero tiene tres rasgos propios: el mismo químico se vende en muchos tamaños, cada producto viene en varias fragancias o colores, y una parte importante de la venta va a clientes institucionales que no revenden, sino que consumen. El catálogo tiene que resolver las tres cosas.",
    },
    {
      type: "table",
      headers: ["Rasgo del rubro", "Qué le exige al catálogo"],
      rows: [
        ["Mismo producto en litro, galón, garrafa de 20 L y caja", "Presentaciones con su propio precio y su propio stock"],
        ["Fragancias y colores (lavanda, limón, pino, floral)", "Elegir la fragancia al pedir, sin crear decenas de productos sueltos"],
        ["Clientes revendedores e institucionales", "Escala de precios por volumen que funcione para ambos"],
        ["Aumentos frecuentes de envases y materia prima", "Cambiar precios en lote, sin editar uno por uno"],
        ["Pedidos mensuales casi idénticos", "Historial por cliente para repetir y detectar a quien dejó de pedir"],
        ["Clientes que pagan a 15 o 30 días", "Ventas a crédito con saldo por cliente y recordatorios de cobro"],
      ],
    },
    {
      type: "p",
      html: "Si tu distribuidora también mueve víveres o consumo masivo, la guía de <a href=\"/blog/por-rubro/catalogo-digital-para-distribuidoras-de-viveres-y-abarrotes-2026\">catálogo para distribuidoras de víveres y abarrotes</a> cubre esa parte. Aquí nos enfocamos en lo propio de la limpieza.",
    },

    { type: "h2", id: "presentaciones", text: "Litro, galón y garrafa: cómo cargar las presentaciones" },
    {
      type: "p",
      html: "El corazón del catálogo de una distribuidora de limpieza es la presentación. El cliente de bodega compra el cloro de 1 litro por caja para revender; el condominio compra la garrafa de 20 litros porque le sale más barato por litro. Cada producto puede tener <strong>variantes con su propio precio y su propio stock</strong>, así que el mismo desinfectante se carga una sola vez con sus tamaños:",
    },
    {
      type: "table",
      headers: ["Producto", "Variante", "Precio", "Precio por litro"],
      rows: [
        ["Desinfectante multiuso", "1 litro", "$1,80", "$1,80"],
        ["Desinfectante multiuso", "Galón (3,8 L)", "$5,70", "$1,50"],
        ["Desinfectante multiuso", "Garrafa 20 L", "$24,00", "$1,20"],
      ],
    },
    {
      type: "p",
      html: "Los precios de la tabla son un ejemplo para mostrar la lógica, no una referencia de mercado. Lo importante es que el cliente vea el <strong>precio por litro</strong> en la descripción de cada presentación grande: el administrador de un condominio o de un restaurante compara por litro, y si se lo das calculado, decide más rápido.",
    },
    {
      type: "h3",
      text: "Y las fragancias, ¿cómo se cargan?",
    },
    {
      type: "p",
      html: "Aquí conviene decidir según cuántas combinaciones tengas. La cantidad de variantes por producto depende del plan: 1 en Gratis, 3 en Básico, 10 en Pro y 15 en Avanzado. Dos formas prácticas de organizarlo:",
    },
    {
      type: "ul",
      items: [
        "<strong>Un producto por presentación, con las fragancias como variantes.</strong> \"Desinfectante 1 L\" con lavanda, limón, pino y floral, cada una con su stock. Es lo más claro cuando la fragancia es lo que más rota y se agota por separado.",
        "<strong>Un producto por fragancia, con las presentaciones como variantes.</strong> \"Desinfectante lavanda\" en 1 L, galón y garrafa. Funciona mejor cuando tu cliente elige primero el aroma y después el tamaño.",
      ],
    },
    {
      type: "p",
      html: "Con 3 fragancias y 3 tamaños, 9 combinaciones caben en un solo producto desde el plan Pro. Elige una forma y úsala igual en todo el catálogo: la consistencia es lo que hace que un pedido de 20 líneas se arme rápido.",
    },

    { type: "h2", id: "dos-clientes", text: "Revendedor e institucional: dos clientes, un solo catálogo" },
    {
      type: "p",
      html: "La mayoría de las distribuidoras de limpieza le vende a dos perfiles que piden distinto. Entenderlos te dice cómo ordenar el catálogo y qué destacar:",
    },
    {
      type: "table",
      headers: ["", "Cliente revendedor", "Cliente institucional"],
      rows: [
        ["Quién es", "Bodega, minimarket, ferretería, tienda de barrio", "Condominio, oficina, restaurante, hotel, colegio, clínica"],
        ["Qué compra", "Muchas marcas y presentaciones chicas para el estante", "Pocos productos en presentaciones grandes (galón, garrafa)"],
        ["Cada cuánto", "Semanal o quincenal", "Mensual, casi siempre lo mismo"],
        ["Qué le importa", "Margen por unidad y que el producto rote", "Precio por litro, entrega puntual y factura o crédito"],
        ["Cómo paga", "Contado o crédito corto", "Transferencia, muchas veces a 15 o 30 días"],
      ],
    },
    {
      type: "p",
      html: "No necesitas dos catálogos. Con <strong>precios al por mayor por cantidad</strong> defines rangos (por ejemplo, de 1 a 5 unidades a un precio, desde 6 a otro y desde 24 a otro) y el cliente elige el suyo al agregar el producto al carrito. Es una opción para productos sin variantes: los que cargaste con varias presentaciones o fragancias ya tienen un precio por cada una. El revendedor que compra la caja completa ve su precio, y el que compra suelto ve el suyo, sin que nadie tenga que preguntarte.",
    },
    {
      type: "p",
      html: "Si todavía no tienes claro cómo armar esa escala sin perder margen, la guía de <a href=\"/blog/emprender/como-calcular-el-precio-al-por-mayor-2026\">cómo calcular el precio al por mayor</a> trae el método paso a paso.",
    },

    { type: "h2", id: "categorias", text: "Cómo organizar el catálogo de limpieza" },
    {
      type: "p",
      html: "Usa las categorías que tu cliente ya tiene en la cabeza. Un administrador de condominio busca \"pisos\" o \"baños\", no el nombre técnico del químico:",
    },
    {
      type: "table",
      headers: ["Categoría", "Qué incluye"],
      rows: [
        ["Pisos y superficies", "Desinfectante, limpiador multiuso, cera, desengrasante"],
        ["Cloro y blanqueadores", "Cloro, hipoclorito, blanqueador de ropa"],
        ["Lavado de ropa", "Detergente en polvo y líquido, suavizante, quitamanchas"],
        ["Cocina y lavaplatos", "Lavaplatos líquido y en crema, desengrasante de cocina"],
        ["Baños", "Limpiador de baño, pastillas para inodoro, ambientador"],
        ["Higiene de manos", "Jabón líquido, gel antibacterial, dispensadores"],
        ["Desechables y papel", "Papel higiénico, toallas de papel, servilletas, bolsas de basura"],
        ["Utensilios", "Escobas, mopas, haraganes, esponjas, guantes, baldes"],
      ],
    },
    {
      type: "p",
      html: "Dentro de cada categoría ordena los productos a mano para que los más pedidos salgan primero. En la descripción de cada químico vale la pena poner el modo de uso, la dilución recomendada si aplica y las precauciones básicas: el cliente institucional lo agradece y te ahorra preguntas por chat.",
    },
    {
      type: "p",
      html: "Sobre las fotos: en limpieza muchas botellas se parecen, y la foto es lo que evita que despacho mande el lavaplatos equivocado. Una foto del envase con la etiqueta visible y fondo blanco funciona mejor que una foto del depósito. La herramienta para <a href=\"/quita-fondo-de-fotos-de-producto\">quitar el fondo de fotos de producto</a> lo hace en segundos desde el celular.",
    },
    {
      type: "img",
      src: "/blog/tablet-catalogo.jpg",
      alt: "Catálogo digital de una distribuidora de productos de limpieza abierto en una tablet, con categorías y precios por presentación",
      caption: "Categorías por uso (pisos, baños, cocina) y precio por presentación: el cliente arma el pedido del mes en minutos.",
    },

    { type: "h2", id: "lista-y-precios", text: "De tu lista en Excel al catálogo, y los aumentos en un paso" },
    {
      type: "p",
      html: "Casi todas las distribuidoras de limpieza ya tienen su lista en Excel o la reciben del fabricante en PDF. No hace falta teclear producto por producto: con la <strong>importación de productos desde Excel o PDF con IA</strong>, subes el archivo, la IA reconoce nombre, precio, stock y categoría, y tú revisas antes de publicar.",
    },
    {
      type: "p",
      html: "Lo que más tiempo quita en el rubro son los aumentos: sube el envase, sube el químico base o sube el flete, y hay que cambiar toda una línea. El <strong>ajuste masivo de precios por categoría</strong> cambia en un paso todos los precios de una categoría (por ejemplo, +6% en \"Cloro y blanqueadores\"). El enlace sigue siendo el mismo, así que tus clientes ven los precios nuevos sin que reenvíes ninguna lista.",
    },
    {
      type: "p",
      html: "Si hoy mandas un PDF por WhatsApp cada vez que cambia algo, la guía de <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-whatsapp-para-distribuidoras-2026\">lista de precios por WhatsApp para distribuidoras</a> explica cómo pasar al enlace sin confundir a tus clientes.",
    },
    {
      type: "cta",
      title: "Sube tu lista de productos de limpieza y publícala hoy",
      text: "Importa tu Excel con IA, carga litros, galones y garrafas con su precio y comparte un enlace que siempre está al día. Empieza gratis.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "stock", text: "Stock por presentación y fragancia" },
    {
      type: "p",
      html: "En limpieza es común tener la garrafa de lavanda y quedarse sin la de limón. Como cada variante tiene su <strong>stock, que se descuenta solo con cada venta</strong>, el cliente ve qué fragancia o tamaño está agotado antes de pedirlo y tu equipo deja de prometer lo que no hay. Eso evita el clásico \"te mandé el de pino porque no había limón\" que termina en devolución.",
    },
    {
      type: "p",
      html: "Para que el número sea confiable, carga las entradas el mismo día que llega mercancía o que termina un lote de envasado. La guía de <a href=\"/blog/emprender/como-organizar-el-inventario-de-tu-negocio-2026\">cómo organizar el inventario de tu negocio</a> trae una rutina sencilla para mantenerlo al día.",
    },

    { type: "h2", id: "pedidos-y-rutas", text: "Pedidos, rutas y fecha de entrega" },
    {
      type: "p",
      html: "La operación típica de una distribuidora de limpieza combina pedidos que llegan solos con visitas de vendedores. El catálogo encaja en las dos:",
    },
    {
      type: "ol",
      items: [
        "<strong>El cliente pide desde el enlace</strong> cuando lo necesita, con precios y stock al día, y el pedido entra ordenado a tu WhatsApp y al panel de órdenes.",
        "<strong>El vendedor en ruta toma el pedido desde el mismo enlace</strong>, frente al cliente, sin lista impresa desactualizada.",
        "<strong>El cliente indica la fecha de entrega</strong> en el checkout, si activas esa opción, y tú agrupas los despachos por zona y día.",
        "<strong>Despacho arma la carga</strong> a partir de las órdenes del día, con cada línea, presentación, fragancia y cantidad.",
      ],
    },
    {
      type: "p",
      html: "En los planes Pro y Avanzado puedes crear <strong>vendedores con enlace propio</strong>: los pedidos que entran por el enlace de cada vendedor le llegan a su WhatsApp y quedan atribuidos a él. Para ordenar el recorrido de tu equipo, revisa <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">cómo organizar las rutas de vendedores de una distribuidora</a> y la guía de <a href=\"/blog/ventas-por-whatsapp/como-hacer-preventa-por-whatsapp-para-distribuidoras-2026\">preventa por WhatsApp para distribuidoras</a>.",
    },

    { type: "h2", id: "credito-y-recompra", text: "Crédito y recompra con clientes institucionales" },
    {
      type: "p",
      html: "El cliente institucional es el más valioso de una distribuidora de productos de limpieza: compra todos los meses, en volumen, y rara vez cambia de proveedor si el servicio es bueno. A cambio, casi siempre pide pagar a 15 o 30 días. Con las <strong>ventas a crédito con recordatorios de pago</strong> registras cada venta a crédito, ves el saldo de cada cliente y el sistema te recuerda los cobros pendientes. Puedes limitar el crédito a clientes con un mínimo de compras previas, para no fiarle el primer pedido grande a alguien nuevo.",
    },
    {
      type: "p",
      html: "Cada orden queda en el panel con su cliente, así que tienes el <strong>historial de compras por cliente</strong>: qué pidió el condominio el mes pasado, en qué presentación y con qué fragancia. Ese historial sirve para dos cosas: repetir el pedido sin errores y detectar al cliente que este mes no pidió, antes de que se acostumbre a otro proveedor. Las reglas para dar crédito sin perder dinero están en la guía de <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">cómo vender a crédito a clientes mayoristas</a>.",
    },

    { type: "h2", id: "pagos", text: "Pagos, monedas y envíos" },
    {
      type: "ul",
      items: [
        "<strong>Métodos de pago a tu medida:</strong> transferencia, pago móvil, efectivo contra entrega, Zelle o el que uses; el cliente elige al confirmar el pedido.",
        "<strong>Multimoneda:</strong> en Venezuela, el catálogo muestra precios en USD y en bolívares con la tasa BCV, sin recalcular la lista cada mañana.",
        "<strong>Zonas y tarifas de envío:</strong> defines a qué zonas despachas y cuánto cuesta, y el total del pedido ya lo incluye.",
        "<strong>QR descargable:</strong> imprime el código del catálogo y déjalo pegado en el cuarto de limpieza del cliente institucional; quien se encarga de reponer pide desde ahí.",
      ],
    },
    {
      type: "p",
      html: "Para ver cómo se combinan estos elementos en cada mercado, revisa cómo venden las distribuidoras en <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-venezuela-2026\">Venezuela</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-colombia-2026\">Colombia</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-mexico-2026\">México</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-ecuador-2026\">Ecuador</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-panama-2026\">Panamá</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-guatemala-2026\">Guatemala</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-costa-rica-2026\">Costa Rica</a> o <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-honduras-2026\">Honduras</a>.",
    },

    { type: "h2", id: "planes", text: "Cuánto cuesta el catálogo para una distribuidora de limpieza" },
    {
      type: "p",
      html: "El plan depende sobre todo de cuántas referencias manejas y de cuántas variantes necesitas por producto:",
    },
    {
      type: "table",
      headers: ["Plan", "Precio", "Productos", "Para qué distribuidora"],
      rows: [
        ["Gratis", "$0 para siempre", "10", "Probar con tus 10 productos más vendidos (1 variante por producto)"],
        ["Básico", "$11.99/mes", "100", "Línea corta: pocos químicos en 3 presentaciones"],
        ["Pro", "$19.99/mes", "500", "La distribuidora típica, con fragancias y tamaños (10 variantes) y vendedores con enlace propio"],
        ["Avanzado", "$34.99/mes", "Ilimitados", "Catálogo grande, punto de venta en el mostrador, CRM de chats y 3 miembros"],
      ],
    },
    {
      type: "p",
      html: "Pagando anual tienes 50% de descuento en todos los planes, y el Avanzado tiene prueba de 7 días. El detalle de cada plan está en la <a href=\"/pricing\">página de precios</a>. Si quieres probar antes de pagar, el <a href=\"/blog/catalogo-digital/catalogo-gratis-para-comercializadoras-2026\">catálogo gratis para comercializadoras</a> explica cómo hacerlo con clientes reales.",
    },

    { type: "h2", id: "errores", text: "5 errores comunes al digitalizar una distribuidora de limpieza" },
    {
      type: "ol",
      items: [
        "<strong>Cargar solo la presentación grande.</strong> Si la bodega compra por litro y el condominio por garrafa, los dos tienen que ver su presentación con su precio.",
        "<strong>Mezclar fragancias en la descripción.</strong> Escribir \"disponible en lavanda, limón y pino\" sin variantes hace que el cliente pida por chat y que el stock nunca cuadre.",
        "<strong>No mostrar el precio por litro.</strong> El cliente institucional compara por litro; si no lo ve, pregunta o se va con quien sí lo muestra.",
        "<strong>Seguir mandando el PDF viejo.</strong> Si conviven el PDF y el enlace, el cliente pide con los precios de antes del aumento.",
        "<strong>Olvidarse del cliente que no repitió.</strong> En limpieza la venta está en la recompra mensual; revisa el historial y escribe a tiempo a quien no pidió.",
      ],
    },
    {
      type: "p",
      html: "Para sumar clientes nuevos (condominios, oficinas y bodegas de tu zona), la guía de <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a> reúne las estrategias que mejor funcionan en el rubro mayorista.",
    },
    {
      type: "cta",
      title: "Pon tu distribuidora de limpieza en un enlace",
      text: "Presentaciones y fragancias con su stock, precios por volumen, crédito controlado y pedidos ordenados por WhatsApp. Crea tu catálogo gratis, sin tarjeta.",
      button: "Empezar gratis",
    },
  ],
  faqs: [
    {
      q: "¿Cómo hago un catálogo para una distribuidora de productos de limpieza?",
      a: "Crea una cuenta en CatalogoHoy, importa tu lista desde Excel o PDF con IA y organízala por uso: pisos, cloro, lavado de ropa, cocina, baños y desechables. Luego carga las presentaciones (litro, galón, garrafa) y las fragancias como variantes con su precio y su stock, configura tus métodos de pago y comparte el enlace. Los pedidos te llegan ordenados por WhatsApp.",
    },
    {
      q: "¿Puedo vender el mismo producto en litro, galón y garrafa con precios distintos?",
      a: "Sí. Cada presentación se carga como una variante del producto con su propio precio y su propio stock, y el cliente elige el tamaño al pedir. Conviene escribir el precio por litro en la descripción de las presentaciones grandes, porque los clientes institucionales comparan así.",
    },
    {
      q: "¿Cómo manejo las fragancias de cada producto?",
      a: "Las fragancias se cargan como variantes, cada una con su stock, para que el cliente vea cuál está disponible antes de pedir. La cantidad de variantes por producto depende del plan: 1 en Gratis, 3 en Básico, 10 en Pro y 15 en Avanzado. Si combinas fragancia y tamaño, el plan Pro suele ser el adecuado.",
    },
    {
      q: "¿Puedo dar precios distintos a revendedores y a clientes que compran poco?",
      a: "Sí, con los precios al por mayor por cantidad. Defines rangos de unidades con su precio y el cliente elige el suyo al agregar el producto al carrito. Se usa en productos sin variantes. Así el revendedor que compra por caja ve su precio y el que compra suelto ve el suyo, desde el mismo catálogo.",
    },
    {
      q: "¿Cómo actualizo los precios cuando suben los envases o la materia prima?",
      a: "Con el ajuste masivo de precios por categoría cambias en un paso todos los precios de una categoría, sin editar producto por producto. Como el enlace del catálogo es siempre el mismo, tus clientes ven los precios nuevos de inmediato sin que reenvíes ninguna lista.",
    },
    {
      q: "¿Puedo venderle a crédito a condominios y empresas?",
      a: "Sí. Puedes registrar ventas a crédito con recordatorios de pago y ver el saldo de cada cliente. También puedes limitar el crédito a clientes con un mínimo de compras previas, para que un cliente nuevo no pida su primer pedido grande a 30 días.",
    },
    {
      q: "¿Qué plan necesita una distribuidora de productos de limpieza?",
      a: "Depende de cuántas referencias y variantes manejes. El plan Gratis permite probar con 10 productos, el Básico cubre 100 productos con 3 variantes por $11.99 al mes, el Pro 500 productos con 10 variantes por $19.99 al mes y el Avanzado productos ilimitados por $34.99 al mes. Pagando anual tienes 50% de descuento.",
    },
  ],
  sources: [
    "Planes y funciones de CatalogoHoy — catalogohoy.com/pricing",
  ],
};
