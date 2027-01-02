import type { BlogArticle } from "../types";

export const catalogoParaDistribuidorasDeViveres2026: BlogArticle = {
  slug: "catalogo-digital-para-distribuidoras-de-viveres-y-abarrotes-2026",
  category: "por-rubro",
  title: "Catálogo digital para distribuidoras de víveres y abarrotes (2026)",
  metaTitle: "Catálogo para distribuidoras de víveres y abarrotes 2026",
  metaDescription:
    "Crea el catálogo digital de tu distribuidora de víveres o abarrotes: precios por bulto y unidad, stock real, preventa y pedidos de bodegas por WhatsApp.",
  excerpt:
    "Precios por unidad, caja y bulto, stock real y pedidos semanales de bodegas y tiendas de barrio que llegan ordenados por WhatsApp.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-02",
  readMinutes: 10,
  coverTitle: "Catálogo para distribuidoras de víveres",
  coverAccent: "víveres",
  coverTagline: "Guía por rubro · 2026",
  coverImage: "/blog/equipo-computadora.jpg",
  keyPoints: [
    "Una distribuidora de víveres vende cientos de referencias con margen estrecho: el catálogo tiene que mostrar precio por presentación (unidad, display, bulto) y stock real.",
    "Las presentaciones se cargan como variantes del producto. En los que tienen una sola presentación, la escala por cantidad premia al tendero que compra más.",
    "La lista del proveedor se importa desde Excel o PDF con IA, y los cambios de precio se aplican en lote por categoría.",
    "El vendedor en ruta toma el pedido de preventa desde el mismo enlace, y el tendero puede reponer entre visitas sin esperar a nadie.",
    "El historial de pedidos por cliente muestra quién compra cada semana y quién dejó de pedir, la base para trabajar la recompra.",
  ],
  blocks: [
    {
      type: "p",
      html: "Un <strong>catálogo digital para distribuidoras de víveres y abarrotes</strong> resuelve el problema más repetido del rubro: la lista de precios que cambia cada semana, los pedidos de 30 líneas que llegan en audios y el vendedor que no sabe si queda arroz antes de prometerlo. Da igual cómo se llame tu cliente en tu país (bodega, abasto, tienda de barrio, colmado, almacén o tiendita de abarrotes): compra seguido, compara precios y quiere que el pedido llegue completo el día de ruta. En esta guía vemos cómo armar el catálogo para ese cliente, qué funciones importan en el rubro y cuánto cuesta.",
    },

    { type: "h2", id: "por-que", text: "Por qué una distribuidora de víveres necesita un catálogo distinto" },
    {
      type: "p",
      html: "Vender víveres al mayor no se parece a vender ropa o accesorios. El producto es conocido (el cliente sabe qué es una harina de 1 kg), así que la decisión se juega en tres cosas: <strong>precio, disponibilidad y entrega</strong>. Si tu catálogo no deja claras esas tres, el tendero llama al otro proveedor.",
    },
    {
      type: "table",
      headers: ["Rasgo del rubro", "Qué le exige al catálogo"],
      rows: [
        ["Cientos de referencias (granos, aceites, enlatados, limpieza, bebidas)", "Categorías claras y un buscador que encuentre el producto en segundos"],
        ["Margen estrecho por producto", "Precio exacto por presentación, sin redondeos que te coman la ganancia"],
        ["Precios del proveedor que cambian seguido", "Actualizar en lote, sin editar producto por producto"],
        ["Pedidos semanales de muchas líneas", "Carrito que suma cantidades y calcula el total, con la escala por volumen a la vista"],
        ["Productos que se agotan rápido", "Stock que se descuenta con cada venta para no prometer lo que no hay"],
        ["Vendedores en ruta y preventa", "La misma lista en el teléfono de todo el equipo, siempre al día"],
      ],
    },
    {
      type: "p",
      html: "Si tu distribuidora maneja varias líneas además de víveres, la guía general de <a href=\"/blog/por-rubro/catalogo-digital-para-mayoristas-y-distribuidoras-2026\">catálogo digital para mayoristas y distribuidoras</a> cubre el panorama completo. Y si también vendes carne, pollo o jamones, revisa la de <a href=\"/blog/por-rubro/catalogo-digital-para-distribuidoras-de-carnes-y-embutidos-2026\">distribuidora de carnes y embutidos</a>, que explica cómo manejar el peso variable. Aquí nos enfocamos en lo propio del consumo masivo.",
    },

    { type: "h2", id: "presentaciones", text: "Precios por unidad, display y bulto: cómo cargarlos" },
    {
      type: "p",
      html: "El dolor de cabeza número uno de una distribuidora de abarrotes es la presentación. El mismo aceite se vende por botella, por caja de 12 o por bulto, y cada uno tiene su precio. Hay dos formas de mostrarlo en el catálogo y en cada producto se usa una de las dos:",
    },
    {
      type: "h3",
      text: "Opción 1: presentaciones como variantes",
    },
    {
      type: "p",
      html: "Cada producto puede tener <strong>variantes con su propio precio y su propio stock</strong>: \"Unidad\", \"Display x12\" y \"Bulto x24\", por ejemplo. El tendero elige la presentación en la ficha y el carrito toma el precio correcto. Es la forma más clara cuando el empaque cambia de verdad (no es lo mismo una botella suelta que una caja cerrada).",
    },
    {
      type: "table",
      headers: ["Producto", "Variante", "Precio", "Precio por unidad"],
      rows: [
        ["Aceite vegetal 1 L", "Unidad", "$2,40", "$2,40"],
        ["Aceite vegetal 1 L", "Caja x12", "$26,40", "$2,20"],
        ["Aceite vegetal 1 L", "Bulto x24", "$50,40", "$2,10"],
      ],
    },
    {
      type: "p",
      html: "La cantidad de variantes por producto depende del plan: 1 en Gratis, 3 en Básico, 10 en Pro y 15 en Avanzado. Para víveres, 3 presentaciones suelen bastar.",
    },
    {
      type: "h3",
      text: "Opción 2: escala de precios por cantidad",
    },
    {
      type: "p",
      html: "Cuando el producto es el mismo y solo cambia cuántas unidades se llevan, usa los <strong>precios al por mayor por cantidad</strong>: defines rangos (de 1 a 11 unidades a un precio, desde 12 a otro, desde 48 a otro) y el cliente elige el suyo al agregar el producto al carrito. El tendero ve la escala en la ficha y sabe exactamente cuánto ahorra si sube el pedido.",
    },
    {
      type: "p",
      html: "Un consejo práctico: publica el <strong>precio por unidad</strong> en la descripción de cada presentación grande. El bodeguero calcula su margen por unidad, y si se lo das hecho, compara más rápido a tu favor.",
    },

    { type: "h2", id: "categorias", text: "Cómo organizar cientos de referencias" },
    {
      type: "p",
      html: "Con 200 o 500 productos, el orden del catálogo es lo que hace que un pedido de 30 líneas se arme en cinco minutos y no en media hora. Usa las categorías que tu cliente ya tiene en la cabeza, las mismas de su estante:",
    },
    {
      type: "table",
      headers: ["Categoría", "Qué incluye"],
      rows: [
        ["Granos y harinas", "Arroz, caraotas o frijoles, lentejas, harina de maíz y de trigo"],
        ["Aceites y grasas", "Aceite vegetal, margarina, manteca"],
        ["Pastas y enlatados", "Pastas, atún, sardinas, salsas, vegetales en lata"],
        ["Azúcar, café y bebidas", "Azúcar, café, té, jugos, refrescos, agua"],
        ["Lácteos y despensa", "Leche en polvo, avena, cereales, condimentos"],
        ["Limpieza del hogar", "Detergente, cloro, jabón de panela, lavaplatos"],
        ["Cuidado personal", "Jabón de baño, champú, papel higiénico, crema dental"],
        ["Snacks y golosinas", "Galletas, chucherías, caramelos por display"],
      ],
    },
    {
      type: "p",
      html: "Dentro de cada categoría puedes ordenar los productos a mano para que los más pedidos aparezcan primero. Y si tu catálogo es grande, el buscador del catálogo es el atajo del tendero que ya sabe lo que quiere: escribe \"atún\" y ve todas las marcas y presentaciones juntas.",
    },
    {
      type: "p",
      html: "Sobre las fotos: en víveres no hace falta una sesión profesional, pero sí que cada producto se reconozca al instante. Una foto del empaque con fondo blanco funciona mejor que una foto del depósito. La herramienta para <a href=\"/quita-fondo-de-fotos-de-producto\">quitar el fondo de fotos de producto</a> lo hace en segundos desde el celular.",
    },
    {
      type: "img",
      src: "/blog/catalogo-movil.jpg",
      alt: "Catálogo digital de una distribuidora de víveres en un teléfono, con productos por categoría, precio y carrito",
      caption: "El tendero arma el pedido semanal desde el teléfono: categorías claras, precio por presentación y carrito con totales.",
    },

    { type: "h2", id: "lista-proveedor", text: "De la lista del proveedor al catálogo sin teclear" },
    {
      type: "p",
      html: "La mayoría de las distribuidoras de abarrotes ya tiene su lista en Excel, o recibe la del proveedor en PDF. No hace falta cargar producto por producto: con la <strong>importación de productos desde Excel o PDF con IA</strong>, subes el archivo, la IA reconoce nombre, precio, stock y categoría, y tú solo revisas antes de publicar.",
    },
    {
      type: "p",
      html: "Después viene lo que más tiempo quita en el rubro: los cambios de precio. Cuando sube el aceite o la harina, el <strong>ajuste masivo de precios por categoría</strong> cambia en un paso todos los precios de esa categoría. El enlace sigue siendo el mismo, así que tus clientes ven los precios nuevos sin que tengas que reenviar ninguna lista.",
    },
    {
      type: "p",
      html: "Si hoy mandas la lista por WhatsApp en PDF, la guía de <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-whatsapp-para-distribuidoras-2026\">lista de precios por WhatsApp para distribuidoras</a> explica cómo hacer el cambio sin confundir a tus clientes.",
    },
    {
      type: "cta",
      title: "Sube la lista de tu distribuidora y publícala hoy",
      text: "Importa tu Excel de víveres con IA, carga las presentaciones y comparte un enlace con precios siempre al día. Empieza gratis.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "stock", text: "Stock real: el fin del \"ya no queda\"" },
    {
      type: "p",
      html: "Pocas cosas molestan más a un tendero que armar el pedido, esperar la ruta y descubrir que faltan cuatro productos. En el catálogo, cada producto (y cada variante) tiene su <strong>stock, que se descuenta solo con cada venta</strong>. Cuando algo se agota, el cliente lo ve antes de pedirlo y tu equipo deja de prometer lo que no hay.",
    },
    {
      type: "p",
      html: "Para que el número sea confiable, define un momento fijo para cuadrar el inventario (por ejemplo, cada vez que llega mercancía del proveedor) y carga las entradas ese mismo día. Si necesitas un método para ordenarlo, la guía de <a href=\"/blog/emprender/como-organizar-el-inventario-de-tu-negocio-2026\">cómo organizar el inventario de tu negocio</a> tiene una rutina sencilla.",
    },

    { type: "h2", id: "preventa", text: "Preventa y rutas: el catálogo en el teléfono del vendedor" },
    {
      type: "p",
      html: "La distribución de víveres en Latinoamérica funciona por preventa: el vendedor visita la bodega, toma el pedido y el camión lo entrega uno o dos días después. El catálogo encaja en ese esquema sin cambiarlo:",
    },
    {
      type: "ol",
      items: [
        "<strong>El vendedor toma el pedido desde el enlace</strong>, frente al tendero, con precios y stock al día. No hay lista impresa desactualizada.",
        "<strong>El pedido entra ordenado</strong> al WhatsApp y al panel de órdenes, con cada línea, su cantidad y el total.",
        "<strong>Despacho arma la carga por ruta</strong> a partir de las órdenes del día.",
        "<strong>Entre visitas, el tendero repone solo</strong>: si se le acaba el azúcar el miércoles, pide desde el mismo enlace sin esperar al vendedor.",
      ],
    },
    {
      type: "p",
      html: "Si activas la <strong>fecha de entrega en el checkout</strong>, el cliente indica qué día necesita el pedido y tú organizas las rutas con esa información. En los planes Pro y Avanzado puedes crear <strong>vendedores con enlace propio</strong>: los pedidos que entran por el enlace de cada vendedor le llegan a su WhatsApp, quedan atribuidos a él y la comisión se calcula sobre las órdenes completadas.",
    },

    { type: "h2", id: "credito", text: "Crédito a bodegas sin perder el control" },
    {
      type: "p",
      html: "En el rubro de víveres, el crédito corto es casi obligatorio: muchas bodegas pagan al recibir el siguiente pedido o a los 7 o 15 días. El riesgo es perder la cuenta de quién debe qué. Con las <strong>ventas a crédito con recordatorios de pago</strong> registras cada venta fiada, ves el saldo de cada cliente y el sistema te recuerda los cobros pendientes.",
    },
    {
      type: "p",
      html: "En el checkout puedes ofrecer contado y crédito, y limitar el crédito a clientes con un mínimo de compras previas, para que un cliente nuevo no pida su primer pedido grande fiado. Una regla sana para empezar: crédito solo después de dos o tres compras pagadas a tiempo.",
    },

    { type: "h2", id: "monedas-pagos", text: "Pagos, monedas y entregas" },
    {
      type: "ul",
      items: [
        "<strong>Métodos de pago a tu medida:</strong> transferencia, pago móvil, efectivo contra entrega, Zelle o el que uses; el cliente elige al confirmar el pedido.",
        "<strong>Multimoneda:</strong> en Venezuela, el catálogo muestra precios en USD y en bolívares con la tasa BCV, sin recalcular la lista cada mañana.",
        "<strong>Zonas y tarifas de envío:</strong> defines a qué zonas despachas y cuánto cuesta, y el total del pedido ya lo incluye.",
        "<strong>Pedido mínimo por escala:</strong> la escala por cantidad incentiva pedidos más grandes sin que tengas que negociar línea por línea.",
      ],
    },
    {
      type: "p",
      html: "Para ver cómo se combinan estos elementos en tu mercado, revisa cómo venden las distribuidoras en <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-venezuela-2026\">Venezuela</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-colombia-2026\">Colombia</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-mexico-2026\">México</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-peru-2026\">Perú</a> o <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-republica-dominicana-2026\">República Dominicana</a>.",
    },

    { type: "h2", id: "recompra", text: "Recompra: el pedido de cada semana" },
    {
      type: "p",
      html: "El negocio de una distribuidora de víveres no está en el primer pedido sino en los 50 que vienen después. Cada orden queda en el panel con su cliente, así que tienes el <strong>historial de compras por cliente</strong>: quién pide cada semana, qué productos repite y quién dejó de pedir. Ese último grupo es el más valioso de revisar: un mensaje a tiempo (\"te extrañamos esta semana, llegó harina\") recupera clientes antes de que se acostumbren a otro proveedor.",
    },
    {
      type: "p",
      html: "Las órdenes se exportan a Excel para cuadrar la semana, y desde el plan Básico tienes analíticas de visitas y productos más vistos para saber qué empujar. Para captar bodegas nuevas, la guía de <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a> reúne las estrategias que funcionan.",
    },

    { type: "h2", id: "planes", text: "Cuánto cuesta el catálogo para una distribuidora de víveres" },
    {
      type: "p",
      html: "El plan depende sobre todo de cuántas referencias manejas:",
    },
    {
      type: "table",
      headers: ["Plan", "Precio", "Productos", "Para qué distribuidora"],
      rows: [
        ["Gratis", "$0 para siempre", "10", "Probar la mecánica con tus 10 productos más vendidos"],
        ["Básico", "$11.99/mes", "100", "Distribuidora pequeña o especializada en pocas líneas"],
        ["Pro", "$19.99/mes", "500", "La distribuidora típica de víveres, con vendedores con enlace propio"],
        ["Avanzado", "$34.99/mes", "Ilimitados", "Catálogo grande, mostrador con punto de venta, CRM de chats y 3 miembros"],
      ],
    },
    {
      type: "p",
      html: "Pagando anual tienes 40% de descuento en todos los planes, y el Avanzado tiene prueba de 7 días. El detalle de cada plan está en la <a href=\"/pricing\">página de precios</a>. Si todavía no decides, empieza con el plan Gratis: el <a href=\"/blog/catalogo-digital/catalogo-gratis-para-comercializadoras-2026\">catálogo gratis para comercializadoras</a> explica cómo probarlo con tus clientes reales.",
    },

    { type: "h2", id: "errores", text: "5 errores comunes al digitalizar una distribuidora de abarrotes" },
    {
      type: "ol",
      items: [
        "<strong>Cargar solo el precio del bulto.</strong> Si el tendero compra por caja o por unidad, necesita ver esas presentaciones; si no, pregunta por chat y el catálogo pierde su sentido.",
        "<strong>Dejar el stock sin actualizar.</strong> Un catálogo que muestra productos agotados genera más reclamos que la lista en papel.",
        "<strong>Seguir mandando el PDF.</strong> Si conviven el PDF viejo y el enlace, el cliente pide con los precios de la semana pasada.",
        "<strong>Fotos genéricas o sin foto.</strong> En víveres hay muchas marcas parecidas; la foto del empaque evita confusiones en el despacho.",
        "<strong>No entrenar al vendedor.</strong> Si el vendedor sigue anotando en una libreta, el tendero nunca aprende a usar el enlace.",
      ],
    },
    {
      type: "cta",
      title: "Pon tu distribuidora de víveres en un enlace",
      text: "Presentaciones con su precio, stock real, crédito controlado y pedidos ordenados por WhatsApp. Crea tu catálogo gratis, sin tarjeta.",
      button: "Empezar gratis",
    },
  ],
  faqs: [
    {
      q: "¿Cómo hago un catálogo para una distribuidora de víveres?",
      a: "Crea una cuenta en CatalogoHoy, importa tu lista de productos desde Excel o PDF con IA y organízala en categorías como granos, aceites, enlatados y limpieza. Luego carga las presentaciones (unidad, caja, bulto) con su precio, el stock y tus métodos de pago, y comparte el enlace con tus clientes. Los pedidos te llegan ordenados por WhatsApp.",
    },
    {
      q: "¿Puedo mostrar precios por unidad, caja y bulto del mismo producto?",
      a: "Sí. Cada presentación se carga como una variante del producto con su propio precio y su propio stock, y el cliente elige cuál quiere al pedir. En los productos que no llevan variantes puedes configurar precios al por mayor por cantidad, con varios tramos que el cliente elige al agregar al carrito.",
    },
    {
      q: "¿Cómo actualizo los precios cuando sube la mercancía?",
      a: "Con el ajuste masivo de precios por categoría cambias en un paso todos los precios de una categoría, sin editar producto por producto. Como el enlace del catálogo es siempre el mismo, tus clientes ven los precios nuevos de inmediato sin que reenvíes ninguna lista.",
    },
    {
      q: "¿Sirve el catálogo para la preventa con vendedores en ruta?",
      a: "Sí. El vendedor toma el pedido desde el enlace del catálogo frente al cliente, con precios y stock al día, y el pedido entra ordenado al WhatsApp y al panel de órdenes. En los planes Pro y Avanzado cada vendedor puede tener su propio enlace, con sus pedidos atribuidos y la comisión calculada sobre las órdenes completadas.",
    },
    {
      q: "¿Puedo venderle a crédito a las bodegas?",
      a: "Sí. Puedes registrar ventas a crédito con recordatorios de pago y ver el saldo de cada cliente. En el checkout puedes ofrecer contado y crédito, y limitar el crédito a clientes con un mínimo de compras previas para no fiarle el primer pedido grande a un cliente nuevo.",
    },
    {
      q: "¿Qué plan necesita una distribuidora de víveres?",
      a: "Depende de cuántas referencias manejes. El plan Gratis permite probar con 10 productos, el Básico cubre 100 por $11.99 al mes, el Pro 500 por $19.99 al mes y el Avanzado productos ilimitados por $34.99 al mes, con punto de venta y CRM de chats. Pagando anual tienes 40% de descuento.",
    },
    {
      q: "¿El catálogo muestra precios en dólares y en bolívares?",
      a: "Sí. Con la multimoneda, el catálogo puede mostrar los precios en USD y en bolívares usando la tasa BCV, así el cliente en Venezuela ve ambos montos sin que recalcules la lista cada día. La tasa se actualiza automáticamente, así nadie recibe precios viejos.",
    },
  ],
  sources: [
    "Planes y funciones de CatalogoHoy — catalogohoy.com/pricing",
  ],
};
