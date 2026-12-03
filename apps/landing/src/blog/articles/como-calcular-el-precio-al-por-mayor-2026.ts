import type { BlogArticle } from "../types";

export const comoCalcularPrecioAlPorMayor2026: BlogArticle = {
  slug: "como-calcular-el-precio-al-por-mayor-2026",
  category: "emprender",
  title: "Cómo calcular el precio al por mayor: fórmula, margen y escala por volumen (2026)",
  metaTitle: "Cómo calcular el precio al por mayor: fórmula 2026",
  metaDescription:
    "Aprende cómo calcular el precio al por mayor paso a paso: costo real, margen vs. markup, escala por volumen, crédito y comisiones, con ejemplos y plantilla",
  excerpt:
    "La fórmula para poner precios al mayor sin perder dinero: costo real, margen correcto, tramos por volumen y una plantilla de Excel lista para copiar.",
  author: "Equipo de CatalogoHoy",
  date: "2026-12-03",
  readMinutes: 11,
  coverTitle: "Cómo calcular el precio al por mayor",
  coverAccent: "precio al por mayor",
  coverTagline: "Guía con fórmulas · 2026",
  coverImage: "/blog/etiquetas-oferta.jpg",
  keyPoints: [
    "El precio al por mayor se calcula sobre el costo real (proveedor + flete + manejo + merma), no sobre el precio que aparece en la factura.",
    "La fórmula correcta es Precio = Costo ÷ (1 − margen). Sumar un porcentaje al costo (markup) da un margen menor al que crees.",
    "Cada tramo de volumen lleva su propio margen: el descuento tiene que compensarse con más unidades vendidas, y eso se puede calcular antes de ofrecerlo.",
    "El crédito a clientes, la comisión del vendedor y la inflación son costos: si no entran en la fórmula, salen de tu ganancia.",
    "Con la escala de precios por cantidad en el catálogo, el cliente ve cuánto ahorra si pide más y el carrito aplica el precio del tramo solo.",
  ],
  blocks: [
    {
      type: "p",
      html: "Saber <strong>cómo calcular el precio al por mayor</strong> es la diferencia entre una distribuidora que crece y una que vende mucho pero nunca ve la ganancia. El error típico es tomar el precio del proveedor, sumarle un porcentaje \"a ojo\" y ofrecer descuentos por volumen sin saber cuánto se está regalando. En esta guía vemos la fórmula paso a paso, con números de ejemplo: cómo sacar el costo real, cómo elegir el margen, cómo armar los tramos por volumen y qué hacer con el crédito, las comisiones y la inflación. Al final tienes una plantilla de Excel lista para copiar.",
    },

    { type: "h2", id: "costo-real", text: "Paso 1: calcula el costo real de cada producto" },
    {
      type: "p",
      html: "El precio de la factura del proveedor no es tu costo. Tu costo real es lo que te cuesta tener el producto listo para despachar en tu depósito. Si calculas el precio sobre la factura, cada flete y cada caja rota sale de tu margen sin que lo notes.",
    },
    {
      type: "table",
      headers: ["Componente", "Qué incluye", "Ejemplo (caja de aceite x12)"],
      rows: [
        ["Precio del proveedor", "Lo que dice la factura, ya con los descuentos que te dieron", "$24.00"],
        ["Flete prorrateado", "Costo del transporte dividido entre las cajas del viaje", "$0.60"],
        ["Carga, descarga y empaque", "Estibadores, bolsas, cinta, etiquetas", "$0.40"],
        ["Merma estimada", "Producto roto, vencido o perdido (aquí 2% del costo)", "$0.50"],
        ["<strong>Costo real</strong>", "La base para calcular el precio", "<strong>$25.50</strong>"],
      ],
    },
    {
      type: "p",
      html: "Los impuestos que puedes recuperar (como el IVA que luego descuentas) no van en el costo; los que no recuperas, sí. Y los gastos fijos del negocio (alquiler, sueldos, luz) no se suman producto por producto: los cubre el margen, como veremos en el paso 4.",
    },

    { type: "h2", id: "formula", text: "Paso 2: la fórmula del precio al por mayor (margen vs. markup)" },
    {
      type: "p",
      html: "Hay dos formas de poner precio a partir del costo, y confundirlas es el error más caro del rubro:",
    },
    {
      type: "ul",
      items: [
        "<strong>Markup (recargo sobre el costo):</strong> Precio = Costo × (1 + recargo). Si el costo es $20 y le sumas 20%, vendes a $24.",
        "<strong>Margen (sobre el precio de venta):</strong> Precio = Costo ÷ (1 − margen). Si el costo es $20 y quieres ganar 20% del precio de venta, vendes a $25.",
      ],
    },
    {
      type: "p",
      html: "En el primer caso ganas $4 sobre $24, que es un margen de 16.7%, no de 20%. Cuando tu meta es un margen (y casi siempre lo es, porque los gastos se miden como porcentaje de las ventas), usa la <strong>fórmula del margen</strong>. Esta tabla te ahorra la cuenta:",
    },
    {
      type: "table",
      headers: ["Margen deseado", "Markup equivalente", "Precio si el costo es $20"],
      rows: [
        ["10%", "11.1%", "$22.22"],
        ["15%", "17.6%", "$23.53"],
        ["20%", "25.0%", "$25.00"],
        ["25%", "33.3%", "$26.67"],
        ["30%", "42.9%", "$28.57"],
        ["40%", "66.7%", "$33.33"],
      ],
    },
    {
      type: "p",
      html: "Regla rápida: si alguien de tu equipo dice \"le meto 30% encima\", está ganando un 23% sobre la venta. No es grave si lo sabes; es grave si planificas como si fuera 30%.",
    },

    { type: "h2", id: "tramos", text: "Paso 3: arma la escala de precios por volumen" },
    {
      type: "p",
      html: "Vender al por mayor significa premiar al cliente que compra más. La forma ordenada de hacerlo es definir <strong>tramos por cantidad</strong>, cada uno con su margen. Con el costo real de $25.50 de la caja de aceite, una escala razonable sería:",
    },
    {
      type: "table",
      headers: ["Tramo", "Margen", "Precio por caja", "Precio por botella", "Ganancia por caja"],
      rows: [
        ["1 a 4 cajas", "22%", "$32.69", "$2.72", "$7.19"],
        ["5 a 19 cajas", "18%", "$31.10", "$2.59", "$5.60"],
        ["20 cajas o más", "14%", "$29.65", "$2.47", "$4.15"],
      ],
    },
    {
      type: "p",
      html: "Fíjate en la última columna: el cliente grande deja menos por caja. Para que el tramo de volumen valga la pena, ese cliente tiene que comprar bastante más. En este ejemplo, para ganar lo mismo que con el primer tramo necesitas vender 1.73 veces más cajas ($7.19 ÷ $4.15). Si el cliente que pide 20 cajas antes ya te pedía 15, el descuento te costó dinero.",
    },
    {
      type: "h3",
      text: "Cuánto más tienes que vender para compensar un descuento",
    },
    {
      type: "p",
      html: "Antes de ofrecer un descuento sobre tu precio, calcula cuánto tiene que crecer el volumen para mantener la misma ganancia. La fórmula es: <strong>aumento de volumen necesario = descuento ÷ (margen − descuento)</strong>.",
    },
    {
      type: "table",
      headers: ["Tu margen actual", "Descuento 5%", "Descuento 10%", "Descuento 15%"],
      rows: [
        ["20%", "+33% de volumen", "+100% de volumen", "+300% de volumen"],
        ["25%", "+25% de volumen", "+67% de volumen", "+150% de volumen"],
        ["30%", "+20% de volumen", "+50% de volumen", "+100% de volumen"],
      ],
    },
    {
      type: "p",
      html: "Con margen de 20%, un descuento de 10% te obliga a vender el doble solo para quedar igual. Por eso los tramos de una distribuidora suelen ir de a pocos puntos: el descuento tiene que mover al cliente al siguiente tramo, no regalarle tu ganancia.",
    },
    {
      type: "p",
      html: "Cuando el empaque cambia de verdad (botella suelta, caja cerrada, bulto), conviene cargar cada presentación como una variante con su precio, como explica la guía de <a href=\"/blog/por-rubro/catalogo-digital-para-distribuidoras-de-viveres-y-abarrotes-2026\">catálogo para distribuidoras de víveres y abarrotes</a>. Cuando el producto es el mismo y solo cambia cuántas unidades se llevan, usa la escala por cantidad.",
    },
    {
      type: "cta",
      title: "Publica tu escala de precios al por mayor",
      text: "Carga tus tramos por cantidad una vez y el carrito aplica el precio correcto en cada pedido. Crea tu catálogo gratis, sin tarjeta.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "margen-minimo", text: "Paso 4: comprueba que el margen cubra tus gastos fijos" },
    {
      type: "p",
      html: "El margen bruto no es ganancia: de ahí salen el alquiler, los sueldos, el combustible de la ruta y todo lo que cuesta mantener la distribuidora abierta. Para saber cuál es tu <strong>margen mínimo</strong>, divide tus gastos fijos del mes entre tus ventas del mes.",
    },
    {
      type: "p",
      html: "Ejemplo: si tus gastos fijos son $3,000 al mes y vendes $25,000 al mes, necesitas un margen promedio de 12% solo para no perder. Todo lo que ganes por encima de ese 12% es la ganancia real. Si tu tramo de mayor volumen tiene un margen de 10%, cada venta de ese tramo te acerca a la pérdida, aunque el pedido sea enorme.",
    },
    {
      type: "p",
      html: "No todos los productos tienen que dejar el mismo margen. Es normal que los productos \"gancho\" (los que el cliente compara con la competencia, como el arroz o el aceite) vayan con margen bajo y que los complementarios (condimentos, limpieza, snacks) lleven uno mayor. Lo que importa es el <strong>margen promedio del pedido</strong>.",
    },

    { type: "h2", id: "credito-comisiones", text: "Paso 5: suma el costo del crédito y de las comisiones" },
    {
      type: "p",
      html: "Dos costos se esconden en casi todas las distribuidoras y casi nunca entran en el precio:",
    },
    {
      type: "h3",
      text: "La comisión del vendedor",
    },
    {
      type: "p",
      html: "Si el vendedor cobra un porcentaje sobre la venta, ese porcentaje se resta del precio igual que el margen. La fórmula queda: <strong>Precio = Costo ÷ (1 − margen − comisión)</strong>. Con la caja de $25.50, margen de 18% y comisión de 3%, el precio sería $32.28 y no $31.10. Si no la incluyes, la comisión sale de tu margen.",
    },
    {
      type: "h3",
      text: "La venta a crédito",
    },
    {
      type: "p",
      html: "Cuando le das 15 o 30 días a un cliente, estás financiando su mercancía con tu dinero, y ese dinero no está disponible para reponer inventario. Una práctica común es tener un <strong>precio de contado y un precio a crédito</strong>, con una diferencia pequeña que cubra ese costo y el riesgo de atraso. Otra es mantener un solo precio y ofrecer un descuento por pronto pago. Lo importante es que la decisión sea tuya y no un regalo involuntario.",
    },
    {
      type: "p",
      html: "En el catálogo puedes registrar ventas a crédito con recordatorios de pago, así el saldo de cada cliente no depende de tu memoria.",
    },

    { type: "h2", id: "inflacion", text: "Paso 6: precios en economías con inflación o dos monedas" },
    {
      type: "p",
      html: "En países donde los precios del proveedor suben seguido, calcular sobre lo que pagaste el mes pasado es perder dinero en cada venta. La regla es calcular sobre el <strong>costo de reposición</strong>: cuánto te va a costar volver a comprar ese producto, no cuánto te costó.",
    },
    {
      type: "ul",
      items: [
        "<strong>Fija tu lista en una moneda estable.</strong> Muchas distribuidoras calculan en dólares y convierten al momento de cobrar.",
        "<strong>Muestra los dos montos.</strong> En Venezuela, el catálogo puede mostrar el precio en USD y en bolívares con la tasa BCV, sin que recalcules la lista cada día.",
        "<strong>Revisa el costo antes de cada compra grande.</strong> Si el proveedor subió, sube tu lista por categoría antes de vender lo que te queda.",
      ],
    },
    {
      type: "p",
      html: "Para ese último punto sirve el <strong>ajuste masivo de precios por categoría</strong>: cambias en un paso todos los precios de una categoría (por ejemplo, +6% a todos los aceites) y el enlace que ya tienen tus clientes muestra los precios nuevos de inmediato.",
    },

    { type: "h2", id: "redondeo", text: "Paso 7: redondea siempre hacia arriba" },
    {
      type: "p",
      html: "Un precio de $32.69 es exacto, pero incómodo. Redondear ayuda al cliente a recordar y comparar, siempre que redondees <strong>hacia arriba</strong>: $32.69 pasa a $32.70 o $32.75, nunca a $32.50. En una distribuidora que vende miles de unidades, redondear hacia abajo unos centavos por caja termina siendo un descuento que nadie aprobó.",
    },

    { type: "h2", id: "plantilla", text: "Plantilla de Excel para calcular el precio al por mayor" },
    {
      type: "p",
      html: "Copia esta estructura en una hoja de cálculo. Una fila por producto y las fórmulas hacen el resto:",
    },
    {
      type: "table",
      headers: ["Columna", "Dato", "Fórmula (fila 2)"],
      rows: [
        ["A", "Producto", "—"],
        ["B", "Precio del proveedor", "—"],
        ["C", "Flete prorrateado", "—"],
        ["D", "Carga, empaque y otros", "—"],
        ["E", "Merma (%)", "—"],
        ["F", "Costo real", "=(B2+C2+D2)*(1+E2)"],
        ["G", "Margen del tramo (%)", "—"],
        ["H", "Comisión del vendedor (%)", "—"],
        ["I", "Precio del tramo", "=F2/(1-G2-H2)"],
        ["J", "Precio redondeado", "=MULTIPLO.SUPERIOR(I2, 0.05)"],
      ],
    },
    {
      type: "p",
      html: "Repite las columnas G a J por cada tramo (1 a 4 cajas, 5 a 19, 20 o más). Según la configuración de tu Excel, los argumentos se separan con coma o con punto y coma, y en inglés la función de redondeo se llama CEILING. Si tu lista ya está en Excel, puedes <strong>importarla al catálogo con IA</strong> desde Excel o PDF: la IA reconoce nombre, precio y categoría, y tú solo revisas antes de publicar.",
    },
    {
      type: "img",
      src: "/blog/tablet-catalogo.jpg",
      alt: "Catálogo digital de una distribuidora en una tablet, con precios por cantidad y carrito de pedido",
      caption: "Una vez calculados, los tramos se publican en el catálogo y el carrito aplica el precio que corresponde a la cantidad pedida.",
    },

    { type: "h2", id: "publicar", text: "Cómo mostrar tus precios al por mayor a los clientes" },
    {
      type: "p",
      html: "Calcular bien no sirve de mucho si el cliente recibe la lista en un PDF de la semana pasada. Lo que mejor funciona es un catálogo en línea donde la escala sea visible y se aplique sola:",
    },
    {
      type: "ul",
      items: [
        "<strong>Precios al por mayor por cantidad:</strong> defines los tramos en cada producto y el cliente ve en la ficha cuánto paga si sube el pedido.",
        "<strong>Carrito que aplica el tramo:</strong> si el cliente pide 20 cajas, el total sale con el precio de 20 cajas, sin que tu vendedor recalcule.",
        "<strong>Stock por variante que se descuenta solo:</strong> nadie pide lo que ya no tienes.",
        "<strong>Pedidos ordenados por WhatsApp:</strong> el pedido llega con productos, cantidades y totales, listo para despachar.",
      ],
    },
    {
      type: "p",
      html: "Si hoy envías la lista por chat, la guía de <a href=\"/blog/ventas-por-whatsapp/lista-de-precios-por-whatsapp-para-distribuidoras-2026\">lista de precios por WhatsApp para distribuidoras</a> explica cómo pasar al enlace sin confundir a tus clientes, y la de <a href=\"/blog/por-rubro/catalogo-digital-para-mayoristas-y-distribuidoras-2026\">catálogo digital para mayoristas y distribuidoras</a> cubre el resto de la configuración.",
    },
    {
      type: "table",
      headers: ["Plan", "Precio", "Productos", "Para quién"],
      rows: [
        ["Gratis", "$0 para siempre", "10", "Probar la escala con tus productos más vendidos"],
        ["Básico", "$11.99/mes", "100", "Distribuidora pequeña o de pocas líneas"],
        ["Pro", "$19.99/mes", "500", "La distribuidora típica, con 2 miembros de equipo"],
        ["Avanzado", "$34.99/mes", "Ilimitados", "Catálogo grande, punto de venta, CRM de chats y 3 miembros"],
      ],
    },
    {
      type: "p",
      html: "Pagando anual tienes 50% de descuento en todos los planes. El detalle está en la <a href=\"/pricing\">página de precios</a>, y si quieres probar sin pagar, el <a href=\"/blog/catalogo-digital/catalogo-gratis-para-comercializadoras-2026\">catálogo gratis para comercializadoras</a> explica cómo empezar.",
    },

    { type: "h2", id: "errores", text: "6 errores comunes al poner precios al por mayor" },
    {
      type: "ol",
      items: [
        "<strong>Calcular sobre la factura y no sobre el costo real.</strong> El flete y la merma salen de tu ganancia.",
        "<strong>Confundir markup con margen.</strong> Sumar 25% al costo da 20% de margen, no 25%.",
        "<strong>Dar descuentos por volumen sin medir el volumen extra.</strong> Si el cliente ya compraba casi lo mismo, el descuento es pérdida.",
        "<strong>Olvidar la comisión y el crédito.</strong> Son costos reales aunque no aparezcan en la factura del proveedor.",
        "<strong>Calcular con el costo viejo en tiempos de inflación.</strong> Usa el costo de reposición.",
        "<strong>Negociar precio por chat con cada cliente.</strong> La escala publicada evita excepciones y regateos; para captar clientes nuevos sin bajar precios, revisa <a href=\"/blog/emprender/como-conseguir-clientes-para-una-distribuidora-2026\">cómo conseguir clientes para una distribuidora</a>.",
      ],
    },
    {
      type: "cta",
      title: "Tu lista de precios al por mayor, siempre al día",
      text: "Importa tu Excel con IA, carga los tramos por cantidad y comparte un enlace que calcula el pedido solo. Empieza gratis hoy.",
      button: "Empezar gratis",
    },
  ],
  faqs: [
    {
      q: "¿Cómo se calcula el precio al por mayor?",
      a: "Primero calcula el costo real del producto: precio del proveedor más flete, manejo y merma. Luego aplica la fórmula Precio = Costo ÷ (1 − margen). Por ejemplo, con un costo de $25.50 y un margen de 18%, el precio al por mayor es $31.10.",
    },
    {
      q: "¿Qué diferencia hay entre margen y markup?",
      a: "El markup es un porcentaje que se suma sobre el costo, y el margen es el porcentaje de ganancia sobre el precio de venta. Un markup de 25% equivale a un margen de 20%. Si tu meta es ganar un porcentaje de las ventas, calcula con la fórmula del margen: Precio = Costo ÷ (1 − margen).",
    },
    {
      q: "¿Qué margen de ganancia se usa al por mayor?",
      a: "No hay un número fijo: depende del rubro, del volumen y de tus gastos. El margen mínimo es el resultado de dividir tus gastos fijos mensuales entre tus ventas mensuales; por ejemplo, $3,000 de gastos sobre $25,000 de ventas exige al menos 12% de margen promedio. Todo lo que esté por encima de ese mínimo es ganancia.",
    },
    {
      q: "¿Cómo armo una escala de precios por volumen?",
      a: "Define tres o cuatro tramos por cantidad (por ejemplo, 1 a 4 cajas, 5 a 19 y 20 o más) y asigna a cada uno un margen un poco menor que el anterior. Antes de publicarlo, comprueba cuánto más tiene que comprar el cliente para que el descuento se pague: el aumento de volumen necesario es descuento ÷ (margen − descuento).",
    },
    {
      q: "¿Debo cobrar más caro si vendo a crédito?",
      a: "Es recomendable, porque al vender a crédito financias la mercancía del cliente con tu dinero y asumes el riesgo de atraso. Una práctica común es tener un precio de contado y otro a crédito con una diferencia pequeña, o un solo precio con descuento por pronto pago. Lo importante es que ese costo esté dentro del precio y no salga de tu margen.",
    },
    {
      q: "¿Cómo incluyo la comisión del vendedor en el precio?",
      a: "Réstala del precio igual que el margen, con la fórmula Precio = Costo ÷ (1 − margen − comisión). Con un costo de $25.50, margen de 18% y comisión de 3%, el precio queda en $32.28. Si la sumas aparte o la olvidas, la comisión sale de tu ganancia.",
    },
    {
      q: "¿Cómo muestro mis precios al por mayor a los clientes?",
      a: "Lo más práctico es un catálogo en línea con precios al por mayor por cantidad: el cliente ve los tramos en la ficha del producto y el carrito aplica el precio correcto según lo que pide. En CatalogoHoy puedes importar tu lista desde Excel o PDF con IA, ajustar precios en lote por categoría y recibir los pedidos ordenados por WhatsApp. El plan Gratis permite probarlo con 10 productos.",
    },
  ],
  sources: [
    "Planes y funciones de CatalogoHoy — catalogohoy.com/pricing",
  ],
};
