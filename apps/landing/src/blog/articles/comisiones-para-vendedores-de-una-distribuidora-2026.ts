import type { BlogArticle } from "../types";

export const comisionesVendedoresDistribuidora2026: BlogArticle = {
  slug: "comisiones-para-vendedores-de-una-distribuidora-2026",
  category: "emprender",
  title: "Comisiones para vendedores de una distribuidora: cómo calcularlas (2026)",
  metaTitle: "Comisiones para vendedores de distribuidora 2026",
  metaDescription:
    "Cómo calcular las comisiones para vendedores de una distribuidora: porcentaje según tu margen, escalas, cobranza, ejemplos y plantilla de liquidación.",
  excerpt:
    "Cuánto pagar, sobre qué base y cuándo: fórmulas, ejemplos con números y una plantilla de liquidación mensual para las comisiones de tu distribuidora.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-22",
  readMinutes: 10,
  coverTitle: "Comisiones para vendedores",
  coverAccent: "vendedores",
  coverTagline: "Guía para distribuidoras 2026",
  coverImage: "/blog/equipo-trabajando.jpg",
  keyPoints: [
    "El porcentaje de comisión sale de tu margen: multiplica tu margen bruto por la parte de esa ganancia que quieres destinar al vendedor. Con 20 % de margen y 15 % para el vendedor, la comisión es 3 % de la venta.",
    "Hay cuatro bases posibles: venta, margen, cobranza o meta cumplida. Para una distribuidora pequeña, un porcentaje fijo sobre la venta entregada es lo más fácil de explicar y de revisar.",
    "Si vendes a crédito, paga al menos una parte de la comisión cuando el cliente paga, no cuando pide. Así el vendedor también cuida la cobranza.",
    "En las escalas por meta, define si el porcentaje mayor se aplica solo al excedente o a toda la venta: con los mismos números, la diferencia puede superar el 50 %.",
    "La mayoría de las discusiones no son por el porcentaje sino por la atribución. Un enlace de catálogo por vendedor deja escrito de quién es cada pedido.",
  ],
  blocks: [
    {
      type: "p",
      html: "Definir las <strong>comisiones para vendedores de una distribuidora</strong> es una de las decisiones que más afecta tu ganancia, y muchas veces se toma copiando el porcentaje de otro negocio. Si pagas de más, vendes mucho y ganas poco. Si pagas de menos o con reglas confusas, los buenos vendedores se van con sus clientes. En esta guía ves cómo sacar el porcentaje desde tu propio margen, sobre qué base conviene pagarlo, cómo manejar las metas y las ventas a crédito, y una plantilla para liquidar cada mes sin discusiones.",
    },

    { type: "h2", id: "bases", text: "Sobre qué se pagan las comisiones para vendedores de una distribuidora" },
    {
      type: "p",
      html: "Antes de hablar de porcentajes hay que decidir la <strong>base</strong>, es decir, el número al que se le aplica. Un 3 % sobre la venta y un 3 % sobre la ganancia son cosas muy distintas. Estas son las cuatro bases más usadas:",
    },
    {
      type: "table",
      headers: ["Base", "Cómo funciona", "Ventaja", "Riesgo"],
      rows: [
        ["Venta", "Un porcentaje de lo vendido y entregado", "Fácil de entender y de revisar", "El vendedor empuja lo que sale rápido, aunque deje poco margen"],
        ["Margen bruto", "Un porcentaje de la ganancia de cada venta", "Alinea al vendedor con tu ganancia y frena los descuentos", "Tienes que mostrarle tus costos o que confíe en tu cálculo"],
        ["Cobranza", "Un porcentaje de lo que el cliente ya pagó", "Protege tu flujo de caja", "El vendedor tarda más en ver su dinero"],
        ["Meta cumplida", "Un bono al llegar a una cifra o a un número de clientes", "Sirve para empujar un objetivo puntual", "Si la meta es imposible, desmotiva desde la primera semana"],
      ],
    },
    {
      type: "p",
      html: "Si tienes entre uno y cinco vendedores, empieza por <strong>un porcentaje fijo sobre la venta entregada</strong>. Es la regla que el vendedor puede calcular solo desde su teléfono, y eso vale mucho: una comisión que no se entiende no motiva. Más adelante puedes sumar una parte por cobranza o un bono por meta.",
    },

    { type: "h2", id: "formula", text: "Cómo calcular el porcentaje desde tu margen" },
    {
      type: "p",
      html: "El porcentaje correcto depende de cuánto ganas, no de cuánto paga el vecino. La cuenta tiene dos datos: tu <strong>margen bruto</strong> (qué parte de la venta te queda después de pagar la mercancía) y la <strong>parte de esa ganancia</strong> que puedes destinar al vendedor.",
    },
    {
      type: "quote",
      text: "Comisión sobre la venta = margen bruto × parte de la ganancia bruta que destinas al vendedor",
    },
    {
      type: "p",
      html: "Un ejemplo: vendes $10,000 en el mes y esa mercancía te costó $8,000. Tu ganancia bruta es $2,000, o sea, un margen de 20 %. Si decides destinar 15 % de esa ganancia al vendedor, le tocan $300, que equivalen a <strong>3 % de la venta</strong>. Los $1,700 restantes tienen que cubrir transporte, depósito, sueldos, mercancía dañada y tu utilidad.",
    },
    {
      type: "p",
      html: "La tabla muestra por qué copiar un porcentaje es peligroso. La misma comisión de 3 % pesa muy distinto según el margen del producto:",
    },
    {
      type: "table",
      headers: ["Margen bruto", "Ganancia bruta por cada $1,000 vendidos", "Comisión de 3 %", "Parte de tu ganancia que se lleva"],
      rows: [
        ["10 %", "$100", "$30", "30 %"],
        ["20 %", "$200", "$30", "15 %"],
        ["30 %", "$300", "$30", "10 %"],
      ],
    },
    {
      type: "p",
      html: "Si no tienes claro tu margen por línea, resuelve eso primero con la guía de <a href=\"/blog/emprender/como-calcular-el-precio-al-por-mayor-2026\">cómo calcular el precio al por mayor</a>. La comisión es un costo más de la venta y debe estar incluida en el precio desde el principio, no salir de lo que sobre.",
    },

    { type: "h3", text: "¿Una sola comisión o una por categoría?" },
    {
      type: "p",
      html: "Si tus márgenes son parecidos, usa un solo porcentaje. Si vendes a la vez productos de mucha rotación y poco margen junto con líneas que dejan más, conviene separar. Con la misma fórmula y 15 % de la ganancia para el vendedor, quedaría así:",
    },
    {
      type: "table",
      headers: ["Línea (ejemplo)", "Margen bruto", "Comisión sobre la venta"],
      rows: [
        ["Alta rotación: arroz, azúcar, aceite", "8 %", "1.2 %"],
        ["Limpieza y cuidado personal", "20 %", "3 %"],
        ["Accesorios y marca propia", "35 %", "5.25 %"],
      ],
    },
    {
      type: "p",
      html: "Los márgenes de la tabla son un ejemplo, reemplázalos por los tuyos. Y no pases de tres niveles: con seis porcentajes distintos nadie sabe cuánto ganó hasta que tú se lo dices.",
    },

    { type: "h2", id: "escalas", text: "Escalas por meta: cuidado con el excedente" },
    {
      type: "p",
      html: "Una escala paga un porcentaje mayor cuando el vendedor supera cierta cifra. Funciona bien, siempre que dejes por escrito <strong>a qué parte de la venta se aplica cada porcentaje</strong>. Supón esta escala mensual y un vendedor que cerró $13,500:",
    },
    {
      type: "table",
      headers: ["Tramo de venta", "Porcentaje", "Venta dentro del tramo", "Comisión"],
      rows: [
        ["Hasta $8,000", "2 %", "$8,000", "$160"],
        ["De $8,000 a $12,000", "3 %", "$4,000", "$120"],
        ["Más de $12,000", "4 %", "$1,500", "$60"],
        ["Total", "", "$13,500", "$340"],
      ],
    },
    {
      type: "p",
      html: "Si en cambio el 4 % se aplicara a toda la venta por haber llegado al último tramo, la comisión sería de $540, casi 59 % más con los mismos números. Las dos formas son válidas, pero si no aclaras cuál usas, el vendedor siempre va a calcular la segunda. Pagar por tramos es más predecible para ti y evita que alguien retenga pedidos o infle el cierre de mes para saltar de nivel.",
    },
    {
      type: "p",
      html: "Para fijar la meta, parte de lo que cada zona vendió en los últimos tres meses y no de un número redondo. Una ruta nueva no puede tener la misma meta que una cartera de cinco años. Si todavía no tienes las zonas ordenadas, la guía de <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">rutas de vendedores de una distribuidora</a> explica cómo repartirlas de forma pareja.",
    },

    {
      type: "cta",
      title: "Cada vendedor con su enlace y su comisión",
      text: "Comparte un catálogo con tus precios y tu stock, recibe los pedidos por WhatsApp y deja escrito de qué vendedor es cada uno. Empieza gratis.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "credito", text: "Ventas a crédito: comisión por vender y por cobrar" },
    {
      type: "p",
      html: "Si pagas toda la comisión cuando sale el pedido, el vendedor ya ganó aunque el cliente nunca pague. En una distribuidora que da 15 o 30 días de plazo, eso termina en una cartera vencida que solo te preocupa a ti. La solución más equilibrada es <strong>dividir la comisión</strong>: una mitad al entregar y la otra al cobrar.",
    },
    {
      type: "table",
      headers: ["Concepto del mes", "Monto", "Porcentaje", "Comisión"],
      rows: [
        ["Venta entregada", "$9,000", "1.5 %", "$135"],
        ["Venta cobrada", "$7,000", "1.5 %", "$105"],
        ["A pagar este mes", "", "", "$240"],
        ["Pendiente por cobrar", "$2,000", "1.5 %", "$30 cuando el cliente pague"],
      ],
    },
    {
      type: "p",
      html: "El vendedor recibe algo de inmediato y tiene un motivo para pasar a cobrar en su próxima visita. Define también qué pasa con las facturas muy vencidas: por ejemplo, que la segunda mitad se pierde si el cliente paga después de 60 días. Para poner límites y plazos sanos por cliente, revisa <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">cómo vender a crédito a clientes mayoristas</a>.",
    },

    {
      type: "img",
      src: "/blog/equipo-computadora.jpg",
      alt: "Equipo de una distribuidora revisando en la computadora las ventas y comisiones del mes",
      caption: "Una liquidación con los pedidos a la vista se revisa en minutos y evita reclamos a fin de mes.",
    },

    { type: "h2", id: "reglas", text: "Las reglas que debes escribir antes de pagar la primera comisión" },
    {
      type: "p",
      html: "Una página basta, pero tiene que existir. Estas son las preguntas que tarde o temprano generan una discusión, con una respuesta sugerida para cada una:",
    },
    {
      type: "table",
      headers: ["Pregunta", "Regla sugerida"],
      rows: [
        ["¿Cuándo se gana la comisión?", "Cuando el pedido se entrega, no cuando se toma"],
        ["¿El envío y los impuestos suman?", "No. La base es la mercancía"],
        ["¿Qué pasa con las devoluciones?", "Se restan de la base del mes en que ocurren"],
        ["¿Y si el vendedor da un descuento?", "La comisión se calcula sobre el precio final, y hay un tope de descuento sin autorización"],
        ["¿De quién es el cliente que pide solo por WhatsApp?", "Del vendedor que lo tiene asignado, mientras lo siga atendiendo"],
        ["¿Qué día se paga?", "Una fecha fija, por ejemplo el día 5 del mes siguiente"],
      ],
    },
    {
      type: "p",
      html: "Un punto aparte es el legal. En muchos países las comisiones cuentan como parte del salario y afectan prestaciones, vacaciones o liquidaciones, y el trato cambia si el vendedor es empleado o independiente. Consulta con tu contador antes de firmar el acuerdo.",
    },

    { type: "h2", id: "plantilla", text: "Plantilla de liquidación mensual de comisiones" },
    {
      type: "p",
      html: "Copia esta estructura en una hoja de cálculo. Cada vendedor debe recibir su fila junto con la lista de pedidos que la compone, para que pueda revisarla:",
    },
    {
      type: "table",
      headers: ["Vendedor", "Venta entregada", "Devoluciones", "Base", "Porcentaje", "Comisión"],
      rows: [
        ["Zona Norte", "$9,500", "$300", "$9,200", "3 %", "$276.00"],
        ["Zona Centro", "$6,400", "$150", "$6,250", "3 %", "$187.50"],
        ["Zona Sur", "$12,100", "$600", "$11,500", "3 %", "$345.00"],
        ["Total", "$28,000", "$1,050", "$26,950", "", "$808.50"],
      ],
    },
    {
      type: "p",
      html: "Envía la liquidación un par de días antes de pagar, con un mensaje corto que invite a revisarla:",
    },
    {
      type: "quote",
      text: "Hola 👋 Esta es tu liquidación del mes: venta entregada $9,500, devoluciones $300, base $9,200, comisión 3 % = $276. Te adjunto la lista de pedidos. Si ves algo que no cuadra, avísame antes del día 4 y lo revisamos.",
    },

    { type: "h2", id: "catalogohoy", text: "Cómo llevar las comisiones con CatalogoHoy" },
    {
      type: "p",
      html: "El trabajo pesado de liquidar no es multiplicar, es reconstruir de quién fue cada pedido entre chats, audios y cuadernos. CatalogoHoy es un catálogo en línea para vender por WhatsApp, y su función de <strong>vendedores con comisión</strong> resuelve esa parte:",
    },
    {
      type: "ul",
      items: [
        "<strong>Un enlace por vendedor:</strong> es tu mismo catálogo, con los mismos precios y el mismo stock, y el cliente ve quién lo atiende.",
        "<strong>El pedido llega al WhatsApp del vendedor</strong> y la orden queda registrada a su nombre en tu panel, aunque el cliente haya pedido solo un domingo.",
        "<strong>Pedidos tomados en la calle:</strong> al crear una orden manual puedes elegir qué vendedor la hizo.",
        "<strong>Comisión calculada sola:</strong> cada vendedor tiene su porcentaje, que se aplica a las órdenes completadas sin contar el envío. Las canceladas no suman y las que siguen abiertas se muestran aparte.",
        "<strong>Reporte por mes:</strong> ves cuánto le toca a cada uno y marcas la comisión como pagada.",
      ],
    },
    {
      type: "p",
      html: "Ten en cuenta que el porcentaje es uno por vendedor. Si usas comisiones por categoría, escalas o una parte por cobranza, toma las órdenes del reporte como base y haz ese ajuste en tu hoja de cálculo.",
    },
    {
      type: "p",
      html: "La función está en el plan Pro ($19.99 al mes, hasta 3 vendedores y 500 productos) y en el Avanzado ($34.99 al mes, hasta 10 vendedores, productos ilimitados y 7 días de prueba). Con pago anual tienes 50 % de descuento. Puedes empezar en el plan Gratis con 10 productos para probar cómo llegan los pedidos y ver el detalle en <a href=\"/pricing\">precios</a>.",
    },

    { type: "h2", id: "errores", text: "Errores comunes al pagar comisiones" },
    {
      type: "ul",
      items: [
        "<strong>Copiar el porcentaje de otra distribuidora</strong> sin saber qué margen tiene ni qué gastos cubre el vendedor.",
        "<strong>Pagar sobre pedidos tomados</strong> y no sobre pedidos entregados: terminas pagando por mercancía que nunca salió.",
        "<strong>Cambiar las reglas a mitad de mes.</strong> Si hay que ajustar, avisa con tiempo y aplícalo desde el mes siguiente.",
        "<strong>Quitarle la comisión al vendedor cuando el cliente pide en línea.</strong> Es la forma más rápida de que tu equipo sabotee el catálogo.",
        "<strong>Premiar solo el volumen:</strong> aparecen los descuentos exagerados y los pedidos a clientes que no pagan.",
        "<strong>Liquidar sin detalle.</strong> Un monto sin la lista de pedidos siempre genera desconfianza.",
      ],
    },
    {
      type: "p",
      html: "Buena parte de los descuentos exagerados desaparece cuando los precios por cantidad son públicos y el vendedor no tiene que negociar cada caja. La <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-volumen-plantilla-para-mayoristas-2026\">plantilla de lista de precios por volumen</a> te ayuda a dejarlos fijos.",
    },
    {
      type: "cta",
      title: "Liquida comisiones sin revisar chats",
      text: "Dale a cada vendedor su enlace del catálogo y ten sus pedidos ordenados en un solo panel. Crea tu cuenta gratis, sin tarjeta.",
      button: "Empezar gratis",
    },

    { type: "h2", id: "checklist", text: "Checklist para tu plan de comisiones" },
    {
      type: "ol",
      items: [
        "Calcula tu margen bruto real, por línea si varía mucho.",
        "Decide qué parte de esa ganancia va al vendedor y conviértela en un porcentaje sobre la venta.",
        "Elige la base: venta entregada, y una parte por cobranza si das crédito.",
        "Escribe las reglas de envío, devoluciones, descuentos y clientes que piden solos.",
        "Haz la prueba con las ventas del mes pasado antes de anunciarlo.",
        "Asigna un enlace a cada vendedor para que los pedidos queden atribuidos.",
        "Fija el día de pago y envía el detalle antes.",
      ],
    },
    {
      type: "p",
      html: "Un buen plan de comisiones cabe en una página, lo entiende el vendedor y te deja ganancia incluso en su mejor mes. Si quieres que tu equipo empiece el año con más clientes que atender, sigue con <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a> o <a href=\"https://auth.catalogohoy.com/signup\">crea tu catálogo gratis</a>.",
    },
  ],
  faqs: [
    {
      q: "¿Cuánto se le paga de comisión a un vendedor de una distribuidora?",
      a: "Depende del margen de la distribuidora, así que no hay un porcentaje único. La forma segura de calcularlo es multiplicar tu margen bruto por la parte de la ganancia que quieres destinar al vendedor. Con un margen de 20 % y 15 % de esa ganancia para el vendedor, la comisión es 3 % de la venta.",
    },
    {
      q: "¿Cómo se calcula la comisión de un vendedor?",
      a: "Toma la venta entregada del mes, resta las devoluciones y multiplica el resultado por el porcentaje acordado. Por ejemplo, con $9,500 entregados y $300 devueltos, la base es $9,200, y con 3 % la comisión es $276. El envío y los impuestos normalmente no se incluyen en la base.",
    },
    {
      q: "¿Es mejor pagar comisión sobre la venta o sobre el margen?",
      a: "Sobre la venta es más fácil de entender y de revisar, por eso conviene a las distribuidoras pequeñas con márgenes parecidos entre productos. Sobre el margen alinea mejor al vendedor con tu ganancia, pero exige compartir costos. Un punto medio es pagar sobre la venta con dos o tres porcentajes según el margen de cada línea.",
    },
    {
      q: "¿Cuándo se paga la comisión si la venta es a crédito?",
      a: "Lo más equilibrado es dividirla: una parte cuando se entrega el pedido y otra cuando el cliente paga. Así el vendedor recibe algo de inmediato y mantiene el interés en cobrar. También conviene fijar un plazo máximo, por ejemplo 60 días, después del cual se pierde la segunda parte.",
    },
    {
      q: "¿El vendedor cobra comisión si el cliente pide solo por WhatsApp o por el catálogo?",
      a: "Lo recomendable es que sí, siempre que el cliente esté asignado a ese vendedor y lo siga atendiendo. Si le quitas la comisión, el vendedor evitará que sus clientes usen el catálogo. Con un enlace propio para cada vendedor, el pedido queda atribuido a él aunque el cliente lo haga por su cuenta.",
    },
    {
      q: "¿Qué es una comisión escalonada?",
      a: "Es una comisión cuyo porcentaje sube cuando el vendedor supera ciertos niveles de venta, por ejemplo 2 % hasta $8,000, 3 % hasta $12,000 y 4 % de ahí en adelante. Hay que aclarar si cada porcentaje se aplica solo a la venta dentro de su tramo o a toda la venta, porque el resultado cambia mucho.",
    },
    {
      q: "¿CatalogoHoy calcula las comisiones de los vendedores?",
      a: "Sí. En los planes Pro (hasta 3 vendedores) y Avanzado (hasta 10), cada vendedor tiene su enlace del catálogo y su porcentaje. La comisión se calcula sobre las órdenes completadas, sin contar el envío, y puedes ver el total por mes y marcarlo como pagado.",
    },
  ],
  sources: [
    "Planes y funciones de CatalogoHoy — catalogohoy.com/pricing",
    "Tipos de comisiones por ventas — pipedrive.com/es/blog/comisiones-por-ventas",
  ],
};
