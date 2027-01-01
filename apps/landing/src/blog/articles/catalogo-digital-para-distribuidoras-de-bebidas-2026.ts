import type { BlogArticle } from "../types";

export const catalogoParaDistribuidorasDeBebidas2026: BlogArticle = {
  slug: "catalogo-digital-para-distribuidoras-de-bebidas-2026",
  category: "por-rubro",
  title: "Catálogo digital para una distribuidora de bebidas (2026)",
  metaTitle: "Catálogo para distribuidoras de bebidas 2026",
  metaDescription:
    "Crea el catálogo de tu distribuidora de bebidas: precio por caja y por unidad, sabores con stock, temporada alta y pedidos ordenados por WhatsApp.",
  excerpt:
    "Cajas, pacas y unidades sueltas, sabores con su stock, precios por volumen y pedidos de bodegas, licorerías y restaurantes ordenados por WhatsApp.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-14",
  readMinutes: 10,
  coverTitle: "Catálogo para distribuidoras de bebidas",
  coverAccent: "bebidas",
  coverTagline: "Guía por rubro · 2026",
  coverImage: "/blog/vendedor-mostrador.jpg",
  keyPoints: [
    "Un catálogo para distribuidoras de bebidas tiene que mostrar cada presentación (lata, botella personal, 1,5 L, 2 L) y su empaque de venta (caja, paca o bulto) con su precio y su stock.",
    "Los sabores y tamaños se cargan como variantes con stock propio, para que el cliente vea qué hay antes de pedir y nadie prometa lo que se agotó.",
    "Los precios al por mayor por cantidad separan al cliente que compra la caja completa del que compra unas pocas unidades, desde el mismo enlace.",
    "Los aumentos del fabricante se aplican en lote por categoría y el enlace no cambia: el cliente siempre ve la lista vigente.",
    "La temporada alta (diciembre, carnaval, fechas de partidos) se prepara con preventa, fecha de entrega en el checkout y stock al día.",
  ],
  blocks: [
    {
      type: "p",
      html: "Una <strong>distribuidora de bebidas</strong> mueve volumen todos los días: cajas de refresco para la bodega, pacas de agua para la oficina, cerveza para la licorería y jugos para el restaurante. Los pedidos llegan por nota de voz, por foto de una lista o por el vendedor que pasó en la mañana, y casi siempre con una pregunta de por medio: \"¿te queda la de 2 litros de naranja?\". Un <strong>catálogo para distribuidoras de bebidas</strong> resuelve eso con un solo enlace donde cada producto muestra su presentación, su precio por caja o por unidad y su stock, y los pedidos llegan completos a tu WhatsApp. En esta guía vemos cómo armarlo, qué funciones importan en el rubro y cuánto cuesta.",
    },

    { type: "h2", id: "por-que", text: "Qué hace distinta a una distribuidora de bebidas" },
    {
      type: "p",
      html: "Las bebidas se parecen a los víveres en que son producto conocido, de alta rotación y margen ajustado. Pero tienen rasgos propios que cambian cómo debe verse el catálogo: se venden por empaque (caja, paca, bulto) más que por unidad, cada marca tiene muchos sabores y tamaños, pesan mucho y ocupan espacio en el camión, y la demanda se dispara en fechas concretas del año.",
    },
    {
      type: "table",
      headers: ["Rasgo del rubro", "Qué le exige al catálogo"],
      rows: [
        ["Venta por caja, paca o bulto, y a veces por unidad", "Dejar claro cuántas unidades trae cada empaque y su precio"],
        ["Muchos sabores y tamaños por marca", "Variantes con su propio stock, sin crear decenas de productos sueltos"],
        ["Clientes que compran poco y clientes que compran mucho", "Escala de precios por volumen que se aplique sola"],
        ["Aumentos frecuentes del fabricante o del embotellador", "Cambiar precios en lote por categoría o por marca"],
        ["Carga pesada y despacho por zonas", "Pedidos completos con fecha de entrega para armar la ruta"],
        ["Picos de demanda en diciembre, carnaval y partidos", "Stock al día y pedidos anticipados antes de la temporada"],
      ],
    },
    {
      type: "p",
      html: "Si tu distribuidora también lleva víveres o consumo masivo, la guía de <a href=\"/blog/por-rubro/catalogo-digital-para-distribuidoras-de-viveres-y-abarrotes-2026\">catálogo para distribuidoras de víveres y abarrotes</a> cubre esa parte. Aquí nos enfocamos en lo propio de las bebidas.",
    },

    { type: "h2", id: "presentaciones", text: "Caja, paca y unidad: cómo cargar las presentaciones" },
    {
      type: "p",
      html: "El error más común al digitalizar una distribuidora de bebidas es poner \"Refresco cola — $9\" sin decir si son 6, 12 o 24 unidades. El cliente pregunta por chat, o peor, pide pensando en otra cantidad. La regla es simple: <strong>el nombre del producto dice la presentación y el empaque</strong>, y la descripción dice cuántas unidades trae y cuánto sale cada una.",
    },
    {
      type: "table",
      headers: ["Producto", "Empaque", "Precio del empaque", "Precio por unidad"],
      rows: [
        ["Refresco cola lata 355 ml", "Caja de 24", "$9,60", "$0,40"],
        ["Refresco cola 2 L", "Paca de 6", "$7,20", "$1,20"],
        ["Agua mineral 600 ml", "Paca de 24", "$6,00", "$0,25"],
        ["Jugo de naranja 1 L", "Caja de 12", "$10,80", "$0,90"],
      ],
    },
    {
      type: "p",
      html: "Los precios de la tabla son un ejemplo para mostrar la lógica, no una referencia de mercado. Lo importante es que el comerciante de bodega piensa en <strong>margen por unidad</strong>: si le das el precio por unidad calculado en la descripción, decide en segundos cuánto le gana a cada lata.",
    },
    {
      type: "h3",
      text: "¿Y si también vendes unidades sueltas?",
    },
    {
      type: "p",
      html: "Muchas distribuidoras venden la caja cerrada a bodegas y unidades sueltas a clientes pequeños. Tienes dos formas de hacerlo: cargar la unidad y la caja como variantes del mismo producto, cada una con su precio, o vender por unidad y usar los precios al por mayor por cantidad, con un tramo \"desde 24 unidades\" que el cliente elige al agregar. La segunda opción es más sencilla de mantener cuando el stock se cuenta en unidades. Un mismo producto usa variantes o tramos, no las dos cosas, así que si además manejas sabores con stock propio, te conviene la primera.",
    },

    { type: "h2", id: "sabores", text: "Sabores, tamaños y stock por variante" },
    {
      type: "p",
      html: "Una sola marca de refresco puede tener cola, naranja, limón, uva y una versión sin azúcar, en lata, 600 ml, 1,5 L y 2 L. Cargar cada combinación como producto aparte vuelve el catálogo imposible de recorrer. Con <strong>variantes con su propio precio y su propio stock</strong>, la marca se carga una vez y el cliente elige sabor y tamaño al pedir.",
    },
    {
      type: "p",
      html: "La cantidad de variantes por producto depende del plan: 1 en Gratis, 3 en Básico, 10 en Pro y 15 en Avanzado. Dos formas prácticas de organizarlo:",
    },
    {
      type: "ul",
      items: [
        "<strong>Un producto por tamaño, con los sabores como variantes.</strong> \"Refresco 2 L — paca de 6\" con cola, naranja, limón y uva, cada uno con su stock. Es lo más claro cuando el precio depende del tamaño y no del sabor.",
        "<strong>Un producto por sabor, con los tamaños como variantes.</strong> \"Refresco cola\" en lata, 600 ml y 2 L. Funciona mejor cuando tu cliente pide por marca y sabor, como pasa con la cerveza.",
      ],
    },
    {
      type: "p",
      html: "Como el <strong>stock de cada variante se descuenta solo con cada venta</strong>, la bodega ve que la de naranja está agotada antes de pedirla, y tu equipo deja de cambiar sabores en el despacho sin avisar. En bebidas eso importa: un cambio de sabor no pedido termina en devolución o en un cliente que no vuelve. Para mantener el número confiable, carga las entradas el mismo día que llega el camión del proveedor; la guía de <a href=\"/blog/emprender/como-organizar-el-inventario-de-tu-negocio-2026\">cómo organizar el inventario de tu negocio</a> trae una rutina sencilla.",
    },

    { type: "h2", id: "clientes", text: "Bodegas, licorerías, restaurantes y eventos" },
    {
      type: "p",
      html: "Una distribuidora de bebidas le vende a perfiles que piden de forma distinta. Conocerlos te dice qué destacar en el catálogo y cómo ordenar los pedidos:",
    },
    {
      type: "table",
      headers: ["Cliente", "Qué compra", "Cada cuánto", "Qué le importa"],
      rows: [
        ["Bodega o minimarket", "Refrescos, agua y jugos en cajas mixtas", "Semanal", "Margen por unidad y que no le falte lo que más rota"],
        ["Licorería", "Cerveza, licores, refrescos para mezclar y hielo", "Semanal, con pico el fin de semana", "Precio por caja y disponibilidad antes del viernes"],
        ["Restaurante o cafetería", "Refrescos, agua, jugos y presentaciones personales", "Quincenal o mensual", "Entrega puntual y pagar a 15 o 30 días"],
        ["Oficina o colegio", "Agua en pacas o botellones", "Mensual, casi siempre igual", "Que llegue sin tener que llamar"],
        ["Eventos y fiestas", "Volumen grande de una sola vez", "Por fecha", "Reservar con anticipación y recibir el día exacto"],
      ],
    },
    {
      type: "p",
      html: "No necesitas un catálogo distinto para cada uno. Con <strong>precios al por mayor por cantidad</strong> defines rangos (por ejemplo, de 1 a 4 cajas a un precio, desde 5 a otro y desde 20 a otro) y el cliente elige el suyo al agregar el producto al carrito. Tú confirmas que la cantidad corresponda cuando recibes el pedido. La licorería que se lleva 30 cajas ve su precio y la bodega que pide 3 ve el suyo, sin que tengas que negociar línea por línea. Si te preocupa perder margen con la escala, la guía de <a href=\"/blog/emprender/como-calcular-el-precio-al-por-mayor-2026\">cómo calcular el precio al por mayor</a> explica el método.",
    },
    {
      type: "p",
      html: "Si vendes bebidas alcohólicas, recuerda que cada país tiene reglas sobre a quién y en qué horario se pueden vender. Escribe tus condiciones de venta en la descripción del catálogo y cúmplelas al despachar.",
    },

    { type: "h2", id: "categorias", text: "Cómo organizar el catálogo de bebidas" },
    {
      type: "p",
      html: "Usa las categorías con las que tu cliente piensa cuando arma el pedido, no las del sistema contable:",
    },
    {
      type: "table",
      headers: ["Categoría", "Qué incluye"],
      rows: [
        ["Refrescos", "Gaseosas por marca, sabor y tamaño"],
        ["Aguas", "Agua mineral, agua con gas, botellones, pacas personales"],
        ["Jugos y néctares", "Jugos en caja, en botella, bebidas de frutas"],
        ["Hidratantes y energizantes", "Bebidas deportivas, energizantes, sueros"],
        ["Cervezas", "Por marca, en lata o botella, por caja o por six pack"],
        ["Licores", "Ron, aguardiente, vodka, vino, según lo que distribuyas"],
        ["Complementos", "Hielo, vasos desechables, pitillos o pajillas"],
      ],
    },
    {
      type: "p",
      html: "Dentro de cada categoría ordena los productos para que los más pedidos salgan primero. Las fotos importan más de lo que parece: muchas botellas se parecen, y la foto con la etiqueta visible es lo que evita que despacho mande el sabor equivocado. Con la herramienta para <a href=\"/quita-fondo-de-fotos-de-producto\">quitar el fondo de fotos de producto</a> dejas cada envase sobre fondo blanco en segundos desde el celular.",
    },
    {
      type: "img",
      src: "/blog/vendedor-mostrador.jpg",
      alt: "Vendedor de una distribuidora de bebidas tomando un pedido desde el catálogo digital en el mostrador de una bodega",
      caption: "El mismo enlace sirve para el cliente que pide solo y para el vendedor que toma el pedido en la bodega.",
    },

    { type: "h2", id: "lista-y-precios", text: "De la lista del proveedor al catálogo, y los aumentos en un paso" },
    {
      type: "p",
      html: "La mayoría de las distribuidoras de bebidas ya tiene su lista en Excel o recibe la del embotellador en PDF. No hace falta escribir producto por producto: con la <strong>importación de productos desde Excel o PDF con IA</strong>, subes el archivo, la IA reconoce nombre, precio, stock y categoría, y tú revisas antes de publicar.",
    },
    {
      type: "p",
      html: "En bebidas los aumentos suelen llegar por marca o por línea completa. El <strong>ajuste masivo de precios por categoría</strong> cambia en un paso todos los precios de una categoría (por ejemplo, +5% en \"Refrescos\"). El enlace del catálogo sigue siendo el mismo, así que tus clientes ven la lista nueva sin que reenvíes ningún PDF, y nadie te pide con el precio de la semana pasada. Si hoy trabajas con PDF por WhatsApp, la guía de <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-whatsapp-para-distribuidoras-2026\">lista de precios por WhatsApp para distribuidoras</a> explica cómo hacer el cambio sin confundir a tus clientes.",
    },
    {
      type: "cta",
      title: "Sube tu lista de bebidas y compártela hoy",
      text: "Importa tu Excel con IA, carga cajas, pacas y sabores con su precio y su stock, y comparte un enlace que siempre está al día. Empieza gratis.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "temporada", text: "Temporada alta: diciembre, carnaval y partidos" },
    {
      type: "p",
      html: "Pocas categorías tienen picos tan marcados como las bebidas. En diciembre, en carnaval o en la semana de un partido importante, la demanda se multiplica y el que se queda sin stock pierde la venta. Tres prácticas ayudan a llegar preparado:",
    },
    {
      type: "ol",
      items: [
        "<strong>Abre la preventa con tiempo.</strong> Comparte el enlace con tus clientes dos o tres semanas antes y pídeles que reserven. Con lo que entra sabes cuánto pedirle al proveedor. La guía de <a href=\"/blog/ventas-por-whatsapp/como-hacer-preventa-por-whatsapp-para-distribuidoras-2026\">preventa por WhatsApp para distribuidoras</a> trae el paso a paso.",
        "<strong>Activa la fecha de entrega en el checkout.</strong> El cliente indica qué día quiere recibir, y tú agrupas los despachos por zona y fecha sin depender de la memoria del vendedor.",
        "<strong>Destaca lo de temporada.</strong> Ordena primero las presentaciones familiares, el hielo y los combos de fiesta, y marca como agotado lo que ya no vas a recibir antes de la fecha.",
      ],
    },

    { type: "h2", id: "pedidos-y-rutas", text: "Pedidos, rutas y vendedores" },
    {
      type: "p",
      html: "La operación típica de una distribuidora de bebidas combina pedidos que llegan solos con vendedores que recorren su zona. El catálogo encaja en las dos:",
    },
    {
      type: "ol",
      items: [
        "<strong>El cliente pide desde el enlace</strong> cuando lo necesita, con precios y stock al día, y el pedido entra ordenado a tu WhatsApp y al panel de órdenes.",
        "<strong>El vendedor toma el pedido desde el mismo enlace</strong>, frente al cliente, sin una lista impresa desactualizada.",
        "<strong>Despacho arma la carga</strong> a partir de las órdenes del día, con cada presentación, sabor y cantidad, y la ruta sale ordenada por zona.",
      ],
    },
    {
      type: "p",
      html: "En los planes Pro y Avanzado puedes crear <strong>vendedores con enlace propio</strong>: los pedidos que entran por el enlace de cada vendedor le llegan a su WhatsApp y quedan atribuidos a él. Para ordenar el recorrido de tu equipo, revisa <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">cómo organizar las rutas de vendedores de una distribuidora</a>. Y como mover una caja suelta cuesta casi lo mismo que mover diez, conviene definir un monto mínimo por pedido; la guía de <a href=\"/blog/ventas-por-whatsapp/como-poner-un-pedido-minimo-para-clientes-mayoristas-2026\">cómo poner un pedido mínimo para clientes mayoristas</a> explica cómo calcularlo y comunicarlo.",
    },

    { type: "h2", id: "credito-y-recompra", text: "Crédito y recompra" },
    {
      type: "p",
      html: "Restaurantes, licorerías y oficinas compran todas las semanas o todos los meses, y muchos piden pagar a 15 o 30 días. Con las <strong>ventas a crédito con recordatorios de pago</strong> registras cada venta a crédito, ves el saldo de cada cliente y el sistema te recuerda los cobros pendientes. Puedes limitar el crédito a clientes con un mínimo de compras previas, para no fiarle el primer pedido grande a alguien que acabas de conocer. Las reglas para hacerlo sin perder dinero están en la guía de <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">cómo vender a crédito a clientes mayoristas</a>.",
    },
    {
      type: "p",
      html: "Cada orden queda en el panel con su cliente, así que tienes el <strong>historial de compras por cliente</strong>: qué pidió la licorería el viernes pasado y en qué cantidades. Ese historial sirve para repetir el pedido sin errores y para detectar al cliente que esta semana no pidió, antes de que se acostumbre a otro proveedor. Si buena parte de tu venta es repetitiva, la guía de <a href=\"/blog/ventas-por-whatsapp/como-manejar-pedidos-recurrentes-de-clientes-mayoristas-2026\">pedidos recurrentes de clientes mayoristas</a> te ayuda a ordenarla.",
    },

    { type: "h2", id: "pagos", text: "Pagos, monedas y envíos" },
    {
      type: "ul",
      items: [
        "<strong>Métodos de pago a tu medida:</strong> transferencia, pago móvil, efectivo contra entrega, Zelle o el que uses; el cliente elige al confirmar el pedido.",
        "<strong>Multimoneda:</strong> en Venezuela, el catálogo muestra precios en USD y en bolívares con la tasa BCV, sin recalcular la lista cada mañana.",
        "<strong>Zonas y tarifas de envío:</strong> defines a qué zonas despachas y cuánto cuesta, y el total del pedido ya lo incluye.",
        "<strong>QR descargable:</strong> imprime el código del catálogo y pégalo junto a la nevera o el depósito de tu cliente; quien repone pide desde ahí.",
      ],
    },
    {
      type: "p",
      html: "Para ver cómo se combinan estos elementos en cada mercado, revisa cómo venden las distribuidoras en <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-venezuela-2026\">Venezuela</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-colombia-2026\">Colombia</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-mexico-2026\">México</a>, <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-ecuador-2026\">Ecuador</a> o <a href=\"/blog/por-pais/asi-venden-las-comercializadoras-y-distribuidoras-en-republica-dominicana-2026\">República Dominicana</a>.",
    },

    { type: "h2", id: "planes", text: "Cuánto cuesta el catálogo para una distribuidora de bebidas" },
    {
      type: "p",
      html: "El plan depende sobre todo de cuántas referencias manejas y de cuántos sabores y tamaños necesitas por producto:",
    },
    {
      type: "table",
      headers: ["Plan", "Precio", "Productos", "Para qué distribuidora"],
      rows: [
        ["Gratis", "$0 para siempre", "10", "Probar con tus 10 productos más vendidos (1 variante por producto)"],
        ["Básico", "$11.99/mes", "100", "Pocas marcas, con hasta 3 sabores o tamaños por producto"],
        ["Pro", "$19.99/mes", "500", "La distribuidora típica, con sabores y tamaños (10 variantes) y vendedores con enlace propio"],
        ["Avanzado", "$34.99/mes", "Ilimitados", "Portafolio grande, punto de venta en el depósito, CRM de chats y 3 miembros"],
      ],
    },
    {
      type: "p",
      html: "Pagando anual tienes 50% de descuento en todos los planes, y el Avanzado tiene prueba de 7 días. El detalle de cada plan está en la <a href=\"/pricing\">página de precios</a>. Si quieres probar con clientes reales antes de pagar, el <a href=\"/blog/catalogo-digital/catalogo-gratis-para-comercializadoras-2026\">catálogo gratis para comercializadoras</a> explica cómo hacerlo.",
    },

    { type: "h2", id: "errores", text: "5 errores comunes al digitalizar una distribuidora de bebidas" },
    {
      type: "ol",
      items: [
        "<strong>No decir cuántas unidades trae el empaque.</strong> \"Caja\" no es suficiente: escribe \"caja de 24\" y el precio por unidad.",
        "<strong>Poner los sabores en la descripción.</strong> \"Disponible en cola, naranja y limón\" sin variantes hace que el cliente pregunte por chat y que el stock nunca cuadre.",
        "<strong>Dejar el stock sin actualizar en temporada.</strong> En diciembre se vende en días lo que en otro mes tarda semanas; carga las entradas el mismo día.",
        "<strong>Seguir mandando la lista vieja.</strong> Si conviven el PDF y el enlace, el cliente pide con los precios de antes del aumento.",
        "<strong>Olvidarse del cliente que no repitió.</strong> En bebidas la venta está en la recompra semanal; revisa el historial y escribe a tiempo a quien no pidió.",
      ],
    },
    {
      type: "p",
      html: "Para sumar bodegas, licorerías y restaurantes nuevos en tu zona, la guía de <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a> reúne las estrategias que mejor funcionan en el rubro mayorista.",
    },
    {
      type: "cta",
      title: "Pon tu distribuidora de bebidas en un enlace",
      text: "Cajas y sabores con su stock, precios por volumen, preventa de temporada y pedidos ordenados por WhatsApp. Crea tu catálogo gratis, sin tarjeta.",
      button: "Empezar gratis",
    },
  ],
  faqs: [
    {
      q: "¿Cómo hago un catálogo para una distribuidora de bebidas?",
      a: "Crea una cuenta en CatalogoHoy, importa tu lista desde Excel o PDF con IA y organízala por tipo de bebida: refrescos, aguas, jugos, cervezas y licores. Luego carga los sabores y tamaños como variantes con su precio y su stock, escribe cuántas unidades trae cada caja o paca, configura tus métodos de pago y comparte el enlace. Los pedidos te llegan ordenados por WhatsApp.",
    },
    {
      q: "¿Puedo vender por caja y por unidad en el mismo catálogo?",
      a: "Sí. Puedes cargar la unidad y la caja como variantes del mismo producto, cada una con su precio, o vender por unidad y configurar precios al por mayor por cantidad, con un tramo para la caja completa que el cliente elige al agregar. Un mismo producto usa una opción o la otra. La segunda es más fácil de mantener cuando cuentas el stock en unidades.",
    },
    {
      q: "¿Cómo manejo los sabores y tamaños de cada bebida?",
      a: "Los sabores y tamaños se cargan como variantes, cada una con su propio stock, para que el cliente vea qué está disponible antes de pedir. La cantidad de variantes por producto depende del plan: 1 en Gratis, 3 en Básico, 10 en Pro y 15 en Avanzado. Una distribuidora que combina sabor y tamaño suele necesitar el plan Pro.",
    },
    {
      q: "¿Cómo doy mejor precio a quien compra más cajas?",
      a: "Con los precios al por mayor por cantidad. Defines rangos de cantidad con su precio y el cliente elige el suyo al agregar el producto al carrito. Así la licorería que compra 20 cajas y la bodega que compra 3 ven cada una su precio desde el mismo enlace.",
    },
    {
      q: "¿Cómo actualizo los precios cuando el fabricante sube la lista?",
      a: "Con el ajuste masivo de precios por categoría cambias en un paso todos los precios de una categoría, como refrescos o cervezas, sin editar producto por producto. El enlace del catálogo no cambia, así que tus clientes ven los precios nuevos de inmediato y no hace falta reenviar ninguna lista.",
    },
    {
      q: "¿Cómo preparo la distribuidora para diciembre y otras temporadas altas?",
      a: "Comparte el catálogo con tus clientes dos o tres semanas antes para que reserven, activa la fecha de entrega en el checkout para agrupar despachos por día y zona, y mantén el stock al día cargando las entradas el mismo día que llega mercancía. Con las reservas sabes cuánto pedirle al proveedor antes del pico.",
    },
    {
      q: "¿Qué plan necesita una distribuidora de bebidas?",
      a: "Depende de cuántas referencias y variantes manejes. El plan Gratis permite probar con 10 productos, el Básico cubre 100 productos con 3 variantes por $11.99 al mes, el Pro 500 productos con 10 variantes por $19.99 al mes y el Avanzado productos ilimitados por $34.99 al mes. Pagando anual tienes 50% de descuento en todos.",
    },
  ],
  sources: [
    "Planes y funciones de CatalogoHoy — catalogohoy.com/pricing",
  ],
};
