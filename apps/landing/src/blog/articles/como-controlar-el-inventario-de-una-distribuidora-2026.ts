import type { BlogArticle } from "../types";

export const comoControlarInventarioDistribuidora2026: BlogArticle = {
  slug: "como-controlar-el-inventario-de-una-distribuidora-2026",
  category: "emprender",
  title: "Cómo controlar el inventario de una distribuidora (guía 2026)",
  metaTitle: "Inventario de una distribuidora: cómo controlarlo 2026",
  metaDescription:
    "Cómo controlar el inventario de una distribuidora: disponible vs. comprometido, punto de reorden, vencimientos, conteo cíclico y pedidos por WhatsApp.",
  excerpt:
    "Disponible, comprometido, punto de reorden y vencimientos: un método práctico para que tu distribuidora no venda lo que no tiene ni guarde lo que no rota.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-20",
  readMinutes: 11,
  coverTitle: "Controla tu inventario",
  coverAccent: "inventario",
  coverTagline: "Guía para distribuidoras 2026",
  coverImage: "/blog/equipo-trabajando.jpg",
  keyPoints: [
    "Controlar el inventario de una distribuidora es saber, en todo momento, cuánto hay en el depósito, cuánto ya está vendido y por despachar, y cuánto queda disponible para vender.",
    "El error más caro no es el robo ni la merma: es vender lo que no tienes. Pasa cuando varios vendedores, la preventa y los pedidos por WhatsApp restan de listas distintas.",
    "Cada producto necesita una unidad de venta clara (unidad, paquete, caja, bulto), un punto de reorden y, si vence, una regla de salida por fecha: lo que vence primero sale primero.",
    "Cuenta poco y seguido: un conteo cíclico semanal de los productos que más rotan detecta diferencias cuando todavía son pequeñas y fáciles de explicar.",
    "Un catálogo en línea con existencias que se descuentan solas con cada pedido convierte la lista que ve el cliente en tu inventario, sin cuadrar tres hojas a mano.",
  ],
  blocks: [
    {
      type: "p",
      html: "Controlar el <strong>inventario de una distribuidora</strong> es muy distinto a llevar el de una tienda. En una tienda, el producto sale por el mostrador y se ve. En una distribuidora, la mercancía se vende antes de salir: el vendedor la toma en preventa, el cliente la pide por WhatsApp, el camión la carga al día siguiente y parte vuelve como devolución. Si cada una de esas etapas se anota en un lugar distinto, el número del sistema deja de coincidir con lo que hay en el depósito y aparecen los pedidos incompletos, los clientes molestos y la mercancía vencida al fondo del estante. En esta guía vemos qué números mirar, cómo controlar el inventario paso a paso, cómo evitar vender lo que no tienes cuando varios vendedores trabajan a la vez y qué herramienta conviene según el tamaño de tu operación.",
    },

    { type: "h2", id: "por-que-es-distinto", text: "Por qué el inventario de una distribuidora se descuadra" },
    {
      type: "p",
      html: "Casi todas las distribuidoras pequeñas y medianas empiezan igual: un Excel con la lista de productos, un cuaderno en el depósito y los pedidos en los chats del dueño y de los vendedores. Funciona mientras hay pocos productos y una sola persona vende. Cuando el negocio crece, el inventario se descuadra por razones muy concretas:",
    },
    {
      type: "ul",
      items: [
        "<strong>Varios canales restan del mismo stock:</strong> el vendedor de calle, la preventa, los pedidos por WhatsApp y el mostrador venden el mismo producto, pero cada uno lo anota en su lugar.",
        "<strong>Unidades de medida mezcladas:</strong> compras por caja, vendes por paquete y a veces por unidad. Si no está claro cuántas unidades trae cada caja, el conteo nunca cuadra.",
        "<strong>Mercancía comprometida que parece disponible:</strong> lo que ya vendiste en preventa sigue en el estante hasta que sale el camión, y otro vendedor lo vuelve a vender.",
        "<strong>Devoluciones y cambios sin registrar:</strong> el producto que vuelve en el camión se guarda, pero nadie lo suma.",
        "<strong>Vencimientos:</strong> en víveres, bebidas, limpieza o cosméticos, la mercancía que no rota se pierde, y nadie se entera hasta el conteo anual.",
      ],
    },
    {
      type: "p",
      html: "La solución no es un software carísimo. Es tener <strong>una sola fuente de verdad</strong> para las existencias y unos pocos hábitos que la mantengan al día.",
    },

    { type: "h2", id: "numeros-clave", text: "Los números del inventario que toda distribuidora debe conocer" },
    {
      type: "p",
      html: "Antes de ordenar el depósito, conviene hablar el mismo idioma. Estos son los conceptos que vas a usar todos los días:",
    },
    {
      type: "table",
      headers: ["Concepto", "Qué significa", "Cómo se calcula o se usa"],
      rows: [
        ["Existencia física", "Lo que hay en el depósito ahora mismo", "Se confirma contando"],
        ["Comprometido", "Lo vendido que todavía no se despachó (preventa, pedidos por confirmar)", "Suma de los pedidos abiertos"],
        ["Disponible", "Lo que todavía puedes vender", "Existencia física − comprometido"],
        ["Punto de reorden", "La cantidad en la que debes pedirle al proveedor", "Venta diaria × días que tarda el proveedor + stock de seguridad"],
        ["Días de inventario", "Cuántos días te dura lo que tienes", "Existencia ÷ venta diaria promedio"],
        ["Merma", "Lo que se pierde por vencimiento, daño o faltante", "Diferencia entre lo registrado y lo contado"],
      ],
    },
    {
      type: "p",
      html: "Un ejemplo: si vendes 12 cajas de aceite al día y tu proveedor tarda 4 días en entregar, necesitas pedir cuando te queden unas 48 cajas, más un margen de seguridad de uno o dos días de venta. Si esperas a ver el estante vacío, vas a pasar varios días diciéndoles a tus clientes que no hay.",
    },

    { type: "h2", id: "paso-a-paso", text: "Cómo controlar el inventario de una distribuidora paso a paso" },

    { type: "h3", text: "Paso 1: arma un catálogo maestro de productos" },
    {
      type: "p",
      html: "Haz una sola lista con todos los productos que vendes. Para cada uno anota: código, nombre exacto (marca, presentación y tamaño), categoría, unidad de venta, cuántas unidades trae la caja o el bulto, costo, precio por cantidad y existencia actual. Esa lista es la base de todo: del pedido al proveedor, de la lista de precios que envías por WhatsApp y del conteo. Si dos vendedores llaman distinto al mismo producto, el inventario se parte en dos.",
    },

    { type: "h3", text: "Paso 2: define una unidad de venta por producto" },
    {
      type: "p",
      html: "La regla de oro es que <strong>el inventario se lleve en la misma unidad en la que vendes</strong>. Si vendes cajas, cuenta cajas. Si vendes la misma galleta por caja y por paquete, trátalas como dos presentaciones del mismo producto, cada una con su existencia, en vez de convertir de cabeza en cada pedido. Así el cliente pide lo mismo que el depósito cuenta.",
    },

    { type: "h3", text: "Paso 3: clasifica tus productos en A, B y C" },
    {
      type: "p",
      html: "No todos los productos merecen la misma atención. En casi cualquier distribuidora, un grupo pequeño de productos concentra la mayor parte de la venta. Clasificarlos ordena el resto del trabajo:",
    },
    {
      type: "table",
      headers: ["Tipo", "Qué productos son", "Cada cuánto contarlos", "Cómo reponerlos"],
      rows: [
        ["A", "Los que más venden (suelen ser pocos)", "Cada semana", "Punto de reorden ajustado y stock de seguridad"],
        ["B", "Rotación media y compra regular", "Cada 15 días", "Pedido fijo al proveedor según la venta del mes"],
        ["C", "Baja rotación o compra ocasional", "Una vez al mes", "Comprar poco y solo con pedidos confirmados"],
      ],
    },

    { type: "h3", text: "Paso 4: separa lo disponible de lo comprometido" },
    {
      type: "p",
      html: "Este es el paso que más dinero ahorra. Cuando un vendedor toma un pedido, esa mercancía debe dejar de estar disponible para los demás en ese mismo momento, aunque el camión salga mañana. Si trabajas con <a href=\"/blog/ventas-por-whatsapp/como-hacer-preventa-por-whatsapp-para-distribuidoras-2026\">preventa por WhatsApp</a>, la suma de pedidos abiertos te dice cuánto vas a despachar y si te alcanza lo que tienes o necesitas comprar antes de cargar.",
    },

    { type: "h3", text: "Paso 5: registra cada entrada, salida y devolución" },
    {
      type: "p",
      html: "Al recibir mercancía, compara la factura del proveedor con lo que llegó y suma solo lo que contaste. Al despachar, resta lo que se cargó. Cuando vuelve una devolución, decide en el momento si regresa al inventario o va a merma. Lo que no se registra el mismo día, se olvida.",
    },

    { type: "h3", text: "Paso 6: lo que vence primero, sale primero" },
    {
      type: "p",
      html: "Si manejas alimentos, bebidas, productos de limpieza o cosméticos, ordena el depósito para que <strong>lo que vence antes quede adelante</strong> y salga primero. Rotula estantes y cajas con la fecha de vencimiento visible y revisa cada semana lo que vence en los próximos 30 días. Esos productos se ofrecen primero, con un precio especial si hace falta, antes de que se conviertan en pérdida.",
    },

    { type: "h3", text: "Paso 7: cuenta poco y seguido" },
    {
      type: "p",
      html: "En vez de cerrar el depósito un día entero una vez al año, usa el <strong>conteo cíclico</strong>: cada semana cuentas los productos A y una o dos categorías más, y comparas con lo registrado. Cuando la diferencia es pequeña, todavía puedes encontrar la causa: un pedido sin registrar, una devolución guardada sin sumar, una caja mal contada. Un conteo completo al mes, rápido y por categorías, cierra el ciclo.",
    },

    {
      type: "cta",
      title: "Que tu lista de precios también sea tu inventario",
      text: "En CatalogoHoy cada producto y presentación tiene su existencia, y se descuenta sola cuando entra un pedido. Crea el catálogo de tu distribuidora gratis.",
      button: "Crear mi catálogo gratis",
    },

    {
      type: "img",
      src: "/blog/equipo-computadora.jpg",
      alt: "Equipo de una distribuidora revisando el inventario de productos en la computadora",
      caption: "Una sola lista con disponible, comprometido y punto de reorden vale más que tres hojas desactualizadas.",
    },

    { type: "h2", id: "varios-vendedores", text: "Cómo evitar vender lo que no tienes cuando varios vendedores venden a la vez" },
    {
      type: "p",
      html: "El problema clásico: el vendedor de la ruta norte le promete 20 cajas a un minimercado, el de la ruta sur le promete las mismas 20 cajas a una bodega y el dueño acepta otro pedido por WhatsApp. Al día siguiente solo hay 25 cajas y alguien queda mal. Para evitarlo:",
    },
    {
      type: "ol",
      items: [
        "<strong>Todos venden desde la misma lista:</strong> nada de que cada vendedor tenga su propio Excel o su propia foto de la lista de precios.",
        "<strong>El pedido se registra donde está el stock:</strong> si el cliente pide desde un catálogo en línea, el pedido y la resta de existencias ocurren en el mismo momento.",
        "<strong>Los agotados dejan de ofrecerse solos:</strong> un producto sin existencias no debería poder pedirse, así nadie promete lo que no hay.",
        "<strong>Los vendedores consultan antes de prometer:</strong> si el catálogo muestra cuántas unidades quedan, el vendedor lo ve en su teléfono en la tienda del cliente.",
      ],
    },
    {
      type: "p",
      html: "Si además tus vendedores visitan clientes por zonas, combina esto con unas <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">rutas de vendedores bien organizadas</a>: saber qué día pide cada cliente te ayuda a prever cuánto vas a despachar cada día de la semana.",
    },

    { type: "h2", id: "herramientas", text: "Cuaderno, Excel, ERP o catálogo con existencias: qué conviene" },
    {
      type: "p",
      html: "La herramienta correcta depende de cuántos productos manejas, cuántas personas venden y por dónde llegan los pedidos:",
    },
    {
      type: "table",
      headers: ["Herramienta", "Funciona bien cuando…", "Se queda corta cuando…"],
      rows: [
        ["Cuaderno", "Empiezas, con pocos productos y una sola persona vendiendo", "Hay más de un vendedor o pedidos por WhatsApp"],
        ["Excel o Google Sheets", "Quieres orden, cálculos de reorden y una persona actualiza", "Cada pedido hay que restarlo a mano y varios venden a la vez"],
        ["Catálogo en línea con existencias", "Los pedidos llegan por WhatsApp, redes, vendedores y mostrador", "Necesitas contabilidad completa, lotes o varios almacenes con traslados"],
        ["ERP", "Tienes varios almacenes, contabilidad integrada y un equipo administrativo", "Eres pequeño: suele ser caro y lento de implementar"],
      ],
    },
    {
      type: "p",
      html: "Para la mayoría de las distribuidoras pequeñas y medianas de Latinoamérica, que venden por WhatsApp y con vendedores en la calle, el salto natural es del Excel a un <strong>catálogo en línea con existencias</strong>. El cliente ve los precios y lo que hay, hace su pedido y el inventario se actualiza sin que nadie tenga que acordarse de anotarlo. Si tu negocio es una tienda más que una distribuidora, la guía para <a href=\"/blog/emprender/como-organizar-el-inventario-de-tu-negocio-2026\">organizar el inventario de un negocio pequeño</a> te va a servir más.",
    },

    { type: "h2", id: "catalogohoy", text: "Cómo llevar el inventario de tu distribuidora en CatalogoHoy" },
    {
      type: "p",
      html: "CatalogoHoy no es un ERP: es un catálogo en línea pensado para vender por WhatsApp, que además lleva las existencias. Para una distribuidora, eso cubre lo que más duele en el día a día:",
    },
    {
      type: "ul",
      items: [
        "<strong>Existencias por producto y por variante:</strong> cada presentación (unidad, paquete, caja) puede tener su propia existencia, que se descuenta sola con cada pedido del catálogo y con cada venta del punto de venta.",
        "<strong>Avisos de stock bajo y agotado:</strong> recibes un correo cuando un producto cruza el umbral que defines, para pedirle al proveedor a tiempo.",
        "<strong>Carrito validado:</strong> antes de confirmar, el catálogo revisa precios y existencias actuales, así el cliente no pide algo que ya se agotó.",
        "<strong>Precios al por mayor por cantidad:</strong> el cliente ve en la ficha cuánto paga según la cantidad y elige su tramo, sin que tengas que enviar una lista distinta a cada uno.",
        "<strong>Importar desde Excel o PDF con IA y editar en grilla:</strong> subes tu lista actual y luego ajustas precios y existencias de muchos productos a la vez, como en una hoja de cálculo.",
        "<strong>Ajuste de precios por categoría y exportación:</strong> si sube el costo de una línea, actualizas toda la categoría en un paso; y puedes descargar tus productos en Excel o CSV para el conteo o el pedido al proveedor.",
      ],
    },
    {
      type: "p",
      html: "Con esto, tu conteo semanal se simplifica: exportas la lista, cuentas por categoría, comparas y corriges las diferencias directamente en la grilla. Y la misma lista que usas para el inventario es la que compartes con tus clientes, como explicamos en la guía de <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-whatsapp-para-distribuidoras-2026\">lista de precios por WhatsApp para distribuidoras</a>.",
    },

    {
      type: "cta",
      title: "Sube tu Excel y deja de cuadrar listas a mano",
      text: "Importa los productos de tu distribuidora con IA, define existencias por presentación y recibe los pedidos de tus clientes con el stock ya descontado.",
      button: "Empezar gratis",
    },

    { type: "h2", id: "errores", text: "Errores comunes al controlar el inventario de una distribuidora" },
    {
      type: "ul",
      items: [
        "<strong>Comprar por intuición:</strong> sin punto de reorden, sobra lo que no rota y falta lo que más se vende.",
        "<strong>Tratar lo comprometido como disponible:</strong> es la causa número uno de pedidos incompletos.",
        "<strong>No registrar devoluciones:</strong> la mercancía que vuelve en el camión queda fuera del sistema y el conteo nunca cuadra.",
        "<strong>Contar una vez al año:</strong> para entonces las diferencias son tan grandes que ya no se puede saber de dónde vienen.",
        "<strong>Ignorar los vencimientos:</strong> en víveres, bebidas o limpieza, un producto vencido es dinero perdido que pudo venderse con un descuento a tiempo.",
        "<strong>Tener una lista por vendedor:</strong> si cada vendedor maneja su propia versión de precios y existencias, el inventario se parte en tantas versiones como vendedores.",
      ],
    },

    { type: "h2", id: "rutina", text: "Una rutina semanal para mantener el inventario al día" },
    {
      type: "p",
      html: "Un inventario confiable se sostiene con hábitos cortos y fijos. Esta rutina cabe en la semana de cualquier distribuidora pequeña:",
    },
    {
      type: "table",
      headers: ["Cuándo", "Qué hacer", "Quién"],
      rows: [
        ["Cada día", "Revisar los avisos de stock bajo y los pedidos abiertos antes de cargar el camión", "Encargado de depósito"],
        ["Cada día", "Registrar entradas, despachos y devoluciones del día", "Encargado de depósito"],
        ["Cada semana", "Contar los productos A y una o dos categorías más; corregir diferencias", "Depósito + dueño"],
        ["Cada semana", "Revisar lo que vence en los próximos 30 días y ofrecerlo primero", "Dueño o vendedores"],
        ["Cada semana", "Hacer el pedido al proveedor con lo que está bajo el punto de reorden", "Dueño o compras"],
        ["Cada mes", "Conteo completo por categorías y revisión de productos sin movimiento", "Todo el equipo"],
      ],
    },
    {
      type: "p",
      html: "Si quieres además que el inventario te ayude a vender, cruza tus productos de mayor rotación con tus mejores clientes y ofréceselos primero; la guía de <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a> tiene ideas para eso. Y para elegir el plan según cuántos productos manejas, revisa los <a href=\"/pricing\">precios de CatalogoHoy</a>: el plan Gratis incluye 10 productos, el Pro ($19.99 al mes) llega a 500 productos y el Avanzado ($34.99 al mes) tiene productos ilimitados y punto de venta, con 7 días de prueba. Puedes <a href=\"https://auth.catalogohoy.com/signup\">crear tu cuenta gratis</a> y probar con tus productos más vendidos.",
    },
  ],
  faqs: [
    {
      q: "¿Cómo se controla el inventario de una distribuidora?",
      a: "Con una sola lista maestra de productos, cada uno con su unidad de venta, existencia y punto de reorden. Cada entrada, despacho y devolución se registra el mismo día, y lo vendido que aún no sale se separa como comprometido. Un conteo cíclico semanal de los productos que más rotan mantiene la lista alineada con el depósito.",
    },
    {
      q: "¿Qué diferencia hay entre stock disponible y stock comprometido?",
      a: "El stock comprometido es la mercancía que ya vendiste pero todavía no despachaste, como los pedidos de preventa. El disponible es la existencia física menos lo comprometido, y es lo único que puedes volver a vender. Confundirlos es la causa más común de pedidos incompletos en una distribuidora.",
    },
    {
      q: "¿Cómo calculo el punto de reorden?",
      a: "Multiplica lo que vendes en promedio por día por los días que tarda tu proveedor en entregar, y suma un stock de seguridad de uno o dos días de venta. Si vendes 12 cajas al día y el proveedor tarda 4 días, debes pedir cuando te queden unas 48 cajas más el margen de seguridad.",
    },
    {
      q: "¿Cada cuánto debe contar el inventario una distribuidora?",
      a: "Lo más práctico es un conteo cíclico: cada semana se cuentan los productos que más venden y una o dos categorías más, y una vez al mes se hace un conteo completo por categorías. Contar poco y seguido permite encontrar la causa de las diferencias mientras todavía son pequeñas.",
    },
    {
      q: "¿Cómo manejo los productos con fecha de vencimiento?",
      a: "Ordena el depósito para que lo que vence primero quede adelante y salga primero, y rotula las cajas con la fecha visible. Revisa cada semana lo que vence en los próximos 30 días y ofrécelo antes a tus clientes, con un precio especial si hace falta, para no convertirlo en merma.",
    },
    {
      q: "¿Sirve Excel para el inventario de una distribuidora?",
      a: "Sirve para empezar a ordenar y calcular puntos de reorden. Se queda corto cuando varios vendedores venden a la vez y los pedidos llegan por WhatsApp, porque cada venta hay que restarla a mano. En ese punto conviene un catálogo en línea con existencias que se descuenten solas con cada pedido.",
    },
    {
      q: "¿Puedo llevar el inventario de mi distribuidora en CatalogoHoy?",
      a: "Sí. CatalogoHoy lleva existencias por producto y por variante, las descuenta solas con cada pedido del catálogo y del punto de venta, y te avisa por correo cuando algo está bajo o agotado. Puedes importar tu lista desde Excel o PDF con IA y empezar gratis con 10 productos.",
    },
  ],
  sources: [
    "Buenas prácticas generales de gestión de inventarios para distribución mayorista (clasificación ABC, punto de reorden, conteo cíclico y salida por fecha de vencimiento)",
  ],
};
