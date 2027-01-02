import type { BlogArticle, BlogFaq } from "../types";

/**
 * Serie "Así venden las comercializadoras y distribuidoras en {País}" (2026-12).
 * Keyword país × rubro mayorista: cada artículo cuenta CÓMO se vende al mayor
 * en ese país (a quién, dónde, cómo se cobra, crédito, logística, facturación)
 * con datos locales propios, y después muestra cómo ordenar esa venta con un
 * catálogo digital. Las secciones de producto son comunes; el contexto, los
 * problemas, los consejos y 3 FAQs son únicos por país.
 */
interface DistribCountry {
  name: string;
  slug: string;
  /** "venezolanas" → "las comercializadoras venezolanas". */
  demonymF: string;
  /** Palabra del metaTitle (≤60 chars): comercializadoras o distribuidoras. */
  metaWord: "comercializadoras" | "distribuidoras";
  currency: string;
  /** Fecha de publicación; por defecto la de la serie (2026-12-02). */
  date?: string;
  coverImage: string;
  bodyImage: string;
  metaDescription: string;
  excerpt: string;
  keyPoints: string[];
  /** 2 párrafos de introducción (HTML). El primero lleva la keyword. */
  intro: [string, string];
  /** Dónde se mueve el comercio mayorista y cómo es un día típico. */
  howTheySell: string[];
  /** [tipo de cliente, cómo compra]. */
  buyers: [string, string][];
  pains: string[];
  currencyNote: string;
  /** [método, cuándo se usa en la venta al mayor]. */
  payments: [string, string][];
  credit: string;
  logistics: string;
  fiscal: string;
  tips: string[];
  faqs: BlogFaq[];
}

const COUNTRIES: DistribCountry[] = [
  // ───────────────────────────── Venezuela ─────────────────────────────
  {
    name: "Venezuela",
    slug: "venezuela",
    demonymF: "venezolanas",
    metaWord: "comercializadoras",
    currency: "dólares y bolívares",
    coverImage: "/blog/vendedor-mostrador.jpg",
    bodyImage: "/blog/pago-pos.jpg",
    metaDescription:
      "Cómo venden al mayor las comercializadoras en Venezuela: bodegas y abastos, precios en $ y Bs. con tasa BCV, Pago Móvil, crédito y pedidos por WhatsApp.",
    excerpt:
      "Bodegas, abastos, vendedores en ruta y precios en dos monedas: así funciona la venta al mayor en Venezuela y cómo ordenarla con un catálogo.",
    keyPoints: [
      "Las comercializadoras venezolanas venden sobre todo a bodegas, abastos, minimarkets y revendedores, y casi todos los pedidos pasan por WhatsApp.",
      "El precio de referencia va en dólares y el cobro muchas veces en bolívares: la lista tiene que mostrar ambos montos con la tasa BCV del día.",
      "Pago Móvil y transferencia dominan el día a día; Zelle y efectivo en divisas pesan en los pedidos grandes.",
      "El crédito a 7 o 15 días es parte del negocio: conviene fijarlo en dólares y darlo solo a clientes con historial.",
      "Un catálogo con escala de precios por cantidad, stock real y pedidos que llegan ordenados reemplaza la lista en PDF que se desactualiza cada semana.",
    ],
    intro: [
      "Si quieres entender <strong>cómo venden las comercializadoras en Venezuela</strong>, hay que mirar el teléfono del vendedor antes que el galpón: ahí llegan los pedidos de las bodegas, las preguntas por la tasa, las capturas de Pago Móvil y las listas de precios reenviadas por tercera vez. La venta al mayor venezolana es rápida, informal en la forma y muy exigente en el fondo — el bodeguero compra a quien le responde primero, con precio claro y mercancía disponible.",
      "En esta guía repasamos a quién le venden las comercializadoras y distribuidoras venezolanas, cómo cotizan en dos monedas, cómo cobran y dan crédito, cómo despachan, y qué cambia cuando la lista de precios deja de ser un PDF y pasa a ser un catálogo digital con pedidos por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista venezolano gira alrededor de centros como el Mercado de Coche en Caracas, las zonas de galpones de Valencia, Maracay y Barquisimeto, y los mayoristas de Maracaibo que abastecen a todo el occidente. Desde ahí sale mercancía hacia miles de bodegas, abastos, charcuterías, farmacias y ferreterías de barrio.",
      "Un día típico de una comercializadora se ve así: a primera hora el vendedor manda la lista de precios actualizada a los grupos y a los clientes fijos; durante la mañana llegan pedidos por WhatsApp (escritos, en audio o con foto de un papel); a mediodía alguien transcribe todo, revisa existencias y confirma; en la tarde sale el camión o el motorizado. Las comercializadoras con vendedores en ruta suman otro frente: visitas en persona, pedidos tomados en libreta y cobros de facturas a crédito.",
    ],
    buyers: [
      ["Bodegas y abastos", "Pedidos semanales o quincenales, muchas líneas pequeñas, sensibles al precio y a la tasa del día."],
      ["Minimarkets y supermercados independientes", "Pedidos más grandes, piden factura y suelen negociar crédito."],
      ["Revendedores por Instagram y WhatsApp", "Compran por docena o por bulto para revender; quieren fotos y precios que puedan reenviar."],
      ["Farmacias, ferreterías y tiendas de rubro", "Compran por catálogo largo (cientos de referencias) y les importa saber qué hay en stock."],
    ],
    pains: [
      "<strong>La lista que envejece en horas:</strong> cambias un precio o se mueve la tasa y el PDF que mandaste en la mañana ya está mal. Los clientes reclaman el precio viejo.",
      "<strong>La pregunta \"¿a cuánto en bolívares?\":</strong> cada pedido trae la misma cuenta manual, con riesgo de equivocarse de tasa.",
      "<strong>Pedidos en audio:</strong> transcribir \"mándame dos bultos de harina, una caja de aceite… no, mejor dos\" es un trabajo de tiempo completo y la fuente principal de errores de despacho.",
      "<strong>El faltante que se descubre al armar:</strong> confirmas 20 cajas y en el galpón quedan 12.",
      "<strong>Cobros por verificar:</strong> capturas de Pago Móvil que hay que cruzar una por una con el banco antes de soltar la mercancía.",
    ],
    currencyNote:
      "La regla en Venezuela es publicar el precio de referencia en dólares y cobrar en la moneda que el cliente tenga: dólares en efectivo, Zelle o bolívares a la tasa del día. Mantener una lista en bolívares obliga a rehacerla cada vez que se mueve la tasa; mantenerla solo en dólares obliga a hacer la cuenta en cada chat. La salida práctica es un catálogo que muestre los dos montos: en CatalogoHoy escribes el precio en dólares, activas la doble moneda y el catálogo calcula los bolívares con la <strong>tasa BCV</strong> automáticamente. El bodeguero ve los dos números y tú no tocas ningún precio cuando cambia la tasa. Si cobras en divisas, recuerda considerar el IGTF cuando aplique a tu tipo de contribuyente.",
    payments: [
      ["Pago Móvil", "El método del día a día para pedidos pequeños y medianos; se verifica el abono en el banco antes de despachar."],
      ["Transferencia bancaria", "Para montos mayores en bolívares (Banesco, Banco de Venezuela, Mercantil, Provincial)."],
      ["Zelle", "Muy usado en ventas al mayor en dólares; conviene pedir el nombre del titular para conciliar."],
      ["Efectivo en divisas", "Común en entregas en el local o en ruta; hay que prever el vuelto."],
    ],
    credit:
      "El crédito al bodeguero es casi obligatorio para competir: lo normal son plazos de 7, 15 y hasta 30 días para clientes fijos. Dos reglas que repiten las comercializadoras que sobreviven: el crédito se fija en dólares (si lo fijas en bolívares, la tasa se come tu margen antes del cobro) y se da solo a quien ya tiene historial de compras pagadas.",
    logistics:
      "En la ciudad se despacha con camión propio, camioneta o motorizado, por rutas fijas (\"los martes, Petare y Guarenas\"). Para el interior, las comercializadoras usan MRW, Zoom y Tealca para paquetes, y transporte de carga contratado para pedidos por bulto. Publicar tus días de ruta y zonas de entrega evita la pregunta de siempre: \"¿cuándo me llega?\".",
    fiscal:
      "Muchos clientes de una comercializadora (minimarkets, farmacias, empresas) necesitan factura fiscal según las normas del SENIAT. El catálogo digital ordena los pedidos y el cobro, pero <strong>no reemplaza tu sistema o máquina fiscal</strong>: el flujo sano es recibir el pedido ordenado por el catálogo, confirmarlo y emitir la factura en tu sistema habitual.",
    tips: [
      "<strong>Manda un solo enlace, no un PDF cada mañana.</strong> El catálogo se actualiza en el mismo enlace: el cliente siempre ve el precio y la tasa del día.",
      "<strong>Pon la escala de bultos a la vista.</strong> \"1 a 4 bultos: $X · 5 o más: $Y\" empuja al bodeguero a redondear hacia arriba.",
      "<strong>Separa contado y crédito en el pedido.</strong> Que el cliente diga cómo va a pagar al hacer el pedido, no cuando llega el camión.",
      "<strong>Publica tus días de ruta por zona.</strong> Ahorra decenas de mensajes por semana y ordena el despacho.",
    ],
    faqs: [
      {
        q: "¿Cómo manejan las comercializadoras venezolanas los precios en dólares y bolívares?",
        a: "Lo más práctico es fijar el precio de referencia en dólares y mostrar el equivalente en bolívares con la tasa BCV del día. En CatalogoHoy la doble moneda hace ese cálculo automáticamente, así la lista no se rehace cada vez que se mueve la tasa y el cliente ve ambos montos antes de pedir.",
      },
      {
        q: "¿Cuál es el método de pago más usado en la venta al mayor en Venezuela?",
        a: "Pago Móvil para pedidos pequeños y medianos, y transferencia bancaria o Zelle para montos grandes. El efectivo en divisas sigue presente en entregas presenciales. Lo importante es publicar los métodos aceptados en el catálogo y verificar cada abono en el banco antes de despachar.",
      },
      {
        q: "¿Conviene dar crédito a las bodegas en Venezuela?",
        a: "Sí, pero con reglas: plazos cortos (7 a 15 días), monto fijado en dólares y solo para clientes con historial de pagos. En CatalogoHoy puedes activar la opción de contado y crédito en el checkout y exigir un mínimo de compras previas antes de que un cliente pueda pedir a crédito.",
      },
    ],
  },

  // ───────────────────────────── Ecuador ─────────────────────────────
  {
    name: "Ecuador",
    slug: "ecuador",
    demonymF: "ecuatorianas",
    metaWord: "distribuidoras",
    currency: "dólares",
    coverImage: "/blog/tienda-abierta.jpg",
    bodyImage: "/blog/equipo-trabajando.jpg",
    metaDescription:
      "Cómo venden al mayor las distribuidoras y comercializadoras en Ecuador: tiendas de barrio, precios en dólares, transferencias, crédito y encomiendas.",
    excerpt:
      "Tiendas de barrio, La Bahía, encomiendas por bus y cobros por transferencia: así se vende al mayor en Ecuador y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las distribuidoras ecuatorianas abastecen sobre todo a tiendas de barrio, micromercados, ferreterías y revendedores, y coordinan casi todo por WhatsApp.",
      "La dolarización simplifica la lista: un solo precio en dólares, sin conversiones, que conviene mostrar siempre visible.",
      "La transferencia bancaria es el cobro principal; los pagos con QR crecen y el efectivo contra entrega sigue fuerte fuera de Quito y Guayaquil.",
      "Las encomiendas por bus y los couriers nacionales (Servientrega, Tramaco) llevan la mercancía a provincias.",
      "La factura electrónica del SRI es obligatoria: el catálogo ordena el pedido y tu sistema de facturación emite el comprobante.",
    ],
    intro: [
      "Entender <strong>cómo venden las distribuidoras en Ecuador</strong> es entender la tienda de barrio: el cliente que compra cada semana, que pide por WhatsApp, que conoce al vendedor por su nombre y que se cambia de proveedor si le fallan dos veces. Las comercializadoras ecuatorianas viven de esa relación — y de responder rápido, con precio claro y la mercancía que de verdad tienen.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Ecuador, cómo cobran y dan crédito, cómo llegan a provincias y qué cambia cuando la lista de precios pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "En Guayaquil, la zona de La Bahía concentra buena parte del comercio al por mayor de ropa, bazar y electrónicos; en Quito, el sector de Ipiales y el centro cumplen ese papel. Cuenca, Ambato, Santo Domingo y Manta tienen sus propios mayoristas que abastecen a las provincias vecinas.",
      "La rutina se repite: vendedores que visitan tiendas con una lista impresa o en el teléfono, pedidos que llegan por WhatsApp a cualquier hora, una persona en oficina que consolida todo, revisa existencias y arma la ruta del día siguiente. Los revendedores de otras ciudades piden por chat y reciben la mercancía por encomienda.",
    ],
    buyers: [
      ["Tiendas de barrio", "Pedidos semanales de muchas referencias en pocas unidades; valoran la visita y el crédito corto."],
      ["Micromercados y minimarkets", "Pedidos más grandes, necesitan factura electrónica y negocian plazo."],
      ["Ferreterías, farmacias y bazares", "Compran por catálogo largo y necesitan saber qué hay en stock antes de pedir."],
      ["Revendedores de provincia", "Piden por WhatsApp, pagan por transferencia y reciben por encomienda."],
    ],
    pains: [
      "<strong>La lista impresa desactualizada:</strong> el vendedor ofrece un precio que ya cambió y el reclamo llega en la factura.",
      "<strong>Pedidos dispersos:</strong> parte por WhatsApp, parte en la libreta del vendedor, parte por llamada; consolidarlos toma horas.",
      "<strong>Stock incierto:</strong> se promete mercancía que ya se vendió a otro cliente esa misma mañana.",
      "<strong>Provincias sin vendedor:</strong> los clientes de otras ciudades dependen de fotos sueltas y audios para hacer su pedido.",
    ],
    currencyNote:
      "Ecuador tiene una ventaja que en otros países se envidia: la economía está dolarizada, así que la lista de precios es un solo número en dólares, sin tasas ni conversiones. Aprovéchalo: publica todos los precios visibles, con la escala de mayoreo a la vista (por unidad, por docena, por caja). El cliente que compara precios entre distribuidoras te incluye en la comparación solo si ve el número; el \"precio por interno\" te deja fuera.",
    payments: [
      ["Transferencia bancaria", "El cobro principal (Pichincha, Guayaquil, Produbanco, Pacífico); se confirma el acreditado antes de despachar."],
      ["Pagos con QR y billeteras", "Crecen rápido entre tiendas y revendedores jóvenes; útiles para montos pequeños."],
      ["Efectivo contra entrega", "Sigue siendo clave en rutas de barrio y fuera de las ciudades grandes."],
      ["Cheque", "Todavía presente con clientes empresariales y pedidos grandes a crédito."],
    ],
    credit:
      "El crédito de 15 a 30 días es habitual con micromercados y clientes fijos; con tiendas de barrio el plazo suele ser de una semana, hasta la siguiente visita. El control de cartera es donde más plata se pierde: saber quién debe, cuánto y desde cuándo, sin depender de la memoria del vendedor.",
    logistics:
      "En la ciudad se reparte con camión o furgoneta propia por rutas fijas. Para provincias, las distribuidoras ecuatorianas combinan couriers como Servientrega y Tramaco con las encomiendas en buses interprovinciales, que siguen siendo la forma más rápida y barata de mandar un bulto a otra ciudad. Publicar tus días de despacho por zona evita cotizar cada envío a mano.",
    fiscal:
      "En Ecuador la factura electrónica del SRI es obligatoria para los negocios con RUC. El catálogo digital no emite comprobantes electrónicos: su trabajo es que el pedido llegue completo y ordenado. El flujo recomendado es recibir el pedido por el catálogo, confirmarlo y emitir la factura en tu sistema de facturación electrónica.",
    tips: [
      "<strong>Dale el enlace del catálogo a tus vendedores.</strong> Precios al día y stock real en el teléfono de cada uno, sin listas impresas.",
      "<strong>Atiende provincias con el mismo catálogo.</strong> El revendedor de Loja o Esmeraldas arma su pedido solo y te lo manda por WhatsApp.",
      "<strong>Publica la escala por docena y por caja.</strong> En una economía dolarizada, el descuento por volumen claro es tu mejor argumento.",
      "<strong>Ten tus días de encomienda a la vista.</strong> \"Despachamos a provincias lunes y jueves\" ordena los pedidos y las expectativas.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Ecuador a las tiendas de barrio?",
        a: "Combinan visitas de vendedores en ruta con pedidos por WhatsApp. La tienda compra semanalmente muchas referencias en pocas unidades, suele pagar por transferencia o en efectivo contra entrega, y valora el crédito corto hasta la siguiente visita. Un catálogo digital permite que la tienda pida entre visitas sin esperar al vendedor.",
      },
      {
        q: "¿Cómo envían mercadería las comercializadoras ecuatorianas a otras provincias?",
        a: "Con couriers nacionales como Servientrega y Tramaco, y con encomiendas en buses interprovinciales, que suelen ser la opción más rápida y económica para bultos. Lo habitual es fijar días de despacho por zona y cobrar por transferencia antes del envío.",
      },
      {
        q: "¿Un catálogo digital emite la factura electrónica del SRI?",
        a: "No. CatalogoHoy ordena los pedidos, el stock y los cobros, pero la factura electrónica se emite en tu sistema de facturación autorizado por el SRI. Lo práctico es usar el pedido del catálogo como base para emitir la factura.",
      },
    ],
  },

  // ───────────────────────────── Colombia ─────────────────────────────
  {
    name: "Colombia",
    slug: "colombia",
    demonymF: "colombianas",
    metaWord: "comercializadoras",
    currency: "pesos colombianos",
    coverImage: "/blog/compras-bolsas.jpg",
    bodyImage: "/blog/equipo-computadora.jpg",
    metaDescription:
      "Cómo venden al mayor las comercializadoras en Colombia: tiendas de barrio, San Victorino y El Hueco, Nequi, crédito, transportadoras y factura DIAN.",
    excerpt:
      "Tenderos, San Victorino, El Hueco, Nequi y transportadoras: así venden al por mayor las comercializadoras colombianas y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "El canal tradicional (tiendas de barrio, droguerías, misceláneas) sigue siendo el gran cliente de las comercializadoras colombianas.",
      "San Victorino en Bogotá y El Hueco en Medellín son las vitrinas mayoristas del país; el revendedor compra ahí y cada vez más por WhatsApp.",
      "Nequi, Daviplata y la transferencia Bancolombia dominan los cobros; los pagos inmediatos interoperables ganan terreno.",
      "Servientrega, Interrapidísimo, Coordinadora y Envía mueven los pedidos a otras ciudades; la contraentrega sigue pesando con clientes nuevos.",
      "La factura electrónica DIAN es obligatoria: el catálogo ordena el pedido, tu sistema factura.",
    ],
    intro: [
      "Para entender <strong>cómo venden las comercializadoras en Colombia</strong> hay que pensar en el tendero: cientos de miles de tiendas de barrio que compran cada semana, que reciben al vendedor en la puerta y que cada vez más piden por WhatsApp entre visita y visita. A eso se suman los revendedores que se abastecen en San Victorino o en El Hueco y venden en redes a todo el país.",
      "En esta guía vemos a quién le venden las comercializadoras y distribuidoras colombianas, cómo cobran y fían, cómo despachan a otras ciudades y qué cambia cuando la lista de precios se convierte en un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "Bogotá tiene en San Victorino y sus alrededores el gran centro mayorista de ropa, bazar, juguetería y temporada; Medellín tiene El Hueco; Cali, Barranquilla y Bucaramanga tienen sus propias zonas de bodegas y mayoristas. Para alimentos, las centrales de abastos como Corabastos marcan el ritmo.",
      "Una comercializadora típica trabaja con preventa: el vendedor visita al tendero, toma el pedido y al día siguiente pasa el camión a entregar. En paralelo, el WhatsApp de la empresa recibe pedidos de clientes fijos, revendedores de otras ciudades y tenderos que se quedaron sin algo a mitad de semana.",
    ],
    buyers: [
      ["Tiendas de barrio", "Pedido semanal por preventa, muchas referencias en pocas unidades, pago contra entrega o fiado corto."],
      ["Droguerías y misceláneas", "Catálogo largo, reposición frecuente y necesidad de saber qué hay disponible."],
      ["Revendedores por redes", "Compran por docena o por paquete para revender por Instagram, TikTok y WhatsApp en todo el país."],
      ["Minimercados y autoservicios", "Pedidos grandes, factura electrónica y plazo de pago negociado."],
    ],
    pains: [
      "<strong>Pedidos entre visitas que se pierden:</strong> el tendero escribe un miércoles y el mensaje queda enterrado en el chat del vendedor.",
      "<strong>Precios distintos según el vendedor:</strong> cada uno maneja su versión de la lista y los descuentos se negocian caso por caso.",
      "<strong>El revendedor de otra ciudad que pide por fotos:</strong> veinte capturas, cuarenta mensajes y un pedido que hay que reconstruir a mano.",
      "<strong>Cartera desordenada:</strong> el fiado se anota en la libreta y nadie sabe bien quién debe qué.",
    ],
    currencyNote:
      "Los precios van en pesos colombianos y conviene escribirlos completos y claros (\"$25.000\"), con la escala de mayoreo visible: por unidad, por docena, por paquete. El comprador colombiano compara mucho entre proveedores; si tu precio no está a la vista, la comparación se hace sin ti.",
    payments: [
      ["Nequi y Daviplata", "Los más usados por tenderos y revendedores para pagos pequeños y medianos."],
      ["Transferencia Bancolombia y otros bancos", "Para montos mayores y clientes empresariales."],
      ["Pagos inmediatos entre bancos", "Cada vez más negocios aceptan transferencias inmediatas interoperables por llave."],
      ["Contraentrega y efectivo", "Fuerte en la ruta de barrio y con revendedores nuevos que aún no confían."],
    ],
    credit:
      "El fiado es parte de la cultura de la tienda de barrio, y la comercializadora lo replica hacia arriba: crédito de 8, 15 o 30 días según el cliente. Funciona cuando hay reglas claras (cupo por cliente, plazo fijo y cobro en la siguiente visita) y un registro que no dependa de la libreta del vendedor.",
    logistics:
      "En la ciudad, camión propio por rutas de preventa. Para otras ciudades, las comercializadoras colombianas trabajan con Servientrega, Interrapidísimo, Coordinadora y Envía para paquetes, y con transportadoras de carga para pedidos grandes. Muchos revendedores piden contraentrega en la primera compra y pasan a pagar por adelantado cuando ya confían.",
    fiscal:
      "La factura electrónica de la DIAN es obligatoria para la mayoría de negocios. El catálogo digital no la emite: su trabajo es que el pedido llegue ordenado y con los datos del cliente. El flujo recomendado es recibir el pedido por el catálogo, confirmarlo y facturar en tu software de facturación electrónica.",
    tips: [
      "<strong>Usa el catálogo para la preventa.</strong> El vendedor toma el pedido desde el mismo enlace que usan los clientes: un solo precio para todos.",
      "<strong>Deja que el tendero pida entre visitas.</strong> El pedido del miércoles llega ordenado al WhatsApp y entra en la ruta del día siguiente.",
      "<strong>Publica la escala por docena y por paquete.</strong> El revendedor calcula su margen solo y redondea hacia arriba.",
      "<strong>Ofrece contraentrega solo en la primera compra.</strong> Después, pago anticipado por Nequi o transferencia.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las comercializadoras en Colombia a las tiendas de barrio?",
        a: "Principalmente por preventa: un vendedor visita la tienda, toma el pedido y el camión entrega al día siguiente. El pago suele ser contra entrega o con fiado corto. Cada vez más tenderos piden también por WhatsApp entre visitas, y un catálogo digital permite que ese pedido llegue completo y ordenado.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Colombia?",
        a: "Nequi y Daviplata para montos pequeños y medianos, transferencia bancaria para pedidos grandes, transferencias inmediatas entre bancos y efectivo contra entrega en las rutas de barrio. Lo recomendable es publicar los métodos aceptados en el catálogo para que el cliente sepa cómo pagar antes de pedir.",
      },
      {
        q: "¿El catálogo reemplaza la factura electrónica DIAN?",
        a: "No. CatalogoHoy ordena pedidos, stock y cobros, pero la factura electrónica se emite en tu software de facturación habilitado ante la DIAN. El pedido del catálogo sirve como base para facturar sin volver a transcribir nada.",
      },
    ],
  },

  // ───────────────────────────── México ─────────────────────────────
  {
    name: "México",
    slug: "mexico",
    demonymF: "mexicanas",
    metaWord: "comercializadoras",
    currency: "pesos mexicanos",
    coverImage: "/blog/etiquetas-oferta.jpg",
    bodyImage: "/blog/cobro-tarjeta.jpg",
    metaDescription:
      "Cómo venden las comercializadoras en México: mayoreo y medio mayoreo, tienditas, SPEI y depósitos en OXXO, crédito, paqueterías y factura CFDI.",
    excerpt:
      "Mayoreo, medio mayoreo, tienditas y revendedoras: así venden las comercializadoras mexicanas por WhatsApp y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las comercializadoras mexicanas manejan tres precios: menudeo, medio mayoreo y mayoreo. La escala tiene que estar a la vista.",
      "Abarroteras, tienditas, misceláneas y revendedoras por catálogo son los grandes compradores, y cada vez piden más por WhatsApp.",
      "SPEI, depósitos en OXXO, Mercado Pago y efectivo cubren casi todos los cobros.",
      "Las paqueterías (Estafeta, DHL, FedEx y otras) llevan los pedidos al interior; los fletes resuelven los pedidos grandes.",
      "Muchos clientes piden factura CFDI: el catálogo ordena el pedido y tu sistema factura.",
    ],
    intro: [
      "Para entender <strong>cómo venden las comercializadoras en México</strong> hay que aprender un idioma propio: menudeo, medio mayoreo y mayoreo. Cada cliente compra en un escalón distinto, y la comercializadora que deja clara su escala vende más rápido que la que contesta \"¿cuántas piezas vas a querer?\" en cada chat. México es además el mercado de comercio por WhatsApp más grande de habla hispana: tienditas, revendedoras y negocios de todo el país piden por mensaje.",
      "En esta guía vemos a quién le venden las comercializadoras y distribuidoras mexicanas, cómo manejan los precios por volumen, cómo cobran y dan crédito, cómo envían al interior y qué cambia con un catálogo digital que recibe pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "La Central de Abasto y el Centro Histórico de la Ciudad de México, el centro de Guadalajara y los mercados mayoristas de Monterrey y Puebla son puntos de referencia del mayoreo. Desde ahí se abastecen abarroteras, tienditas de la esquina, papelerías, estéticas y miles de revendedoras que venden por catálogo o en redes.",
      "La comercializadora mexicana suele vender en dos frentes: el local o bodega, donde el cliente llega a surtirse, y el WhatsApp, donde llegan pedidos de clientes fijos y de revendedores de otros estados. Muchas trabajan también con agentes de ventas o vendedores por comisión que levantan pedidos en su zona.",
    ],
    buyers: [
      ["Tienditas, abarrotes y misceláneas", "Surten cada semana; compran por caja o por paquete y valoran la entrega en su local."],
      ["Revendedoras y vendedoras por catálogo", "Compran medio mayoreo para revender a su red; necesitan fotos y precios que puedan compartir."],
      ["Papelerías, estéticas y negocios de rubro", "Catálogo largo y reposición frecuente de muchas referencias."],
      ["Clientes de otros estados", "Piden por WhatsApp, pagan por SPEI o depósito y reciben por paquetería."],
    ],
    pains: [
      "<strong>\"¿Cuánto es el mayoreo?\":</strong> la pregunta que llega cien veces al día y que siempre tiene la misma respuesta.",
      "<strong>Comprobantes de depósito por verificar:</strong> fotos de tickets de OXXO y capturas de SPEI que hay que cruzar con el banco.",
      "<strong>Pedidos de revendedoras en desorden:</strong> \"de este modelo 3, del otro 2 en rosa, ¿tienes el de la foto?\".",
      "<strong>Agentes con precios distintos:</strong> cada vendedor maneja su lista y su descuento.",
    ],
    currencyNote:
      "Los precios van en pesos mexicanos y la clave es publicar la escala completa: precio de menudeo, de medio mayoreo (por ejemplo, desde 6 piezas) y de mayoreo (desde 12 o desde una caja). Cuando la revendedora ve que con dos piezas más baja al siguiente escalón, redondea para arriba sola. En CatalogoHoy configuras esos rangos en cada producto y el cliente elige el suyo al agregar el producto al carrito.",
    payments: [
      ["Transferencia SPEI", "Inmediata entre bancos, la más usada con clientes fijos y pedidos grandes."],
      ["Depósito en OXXO y tiendas de conveniencia", "Imprescindible para clientes sin cuenta bancaria o de otros estados."],
      ["Mercado Pago y links de pago", "Para cobrar con tarjeta sin terminal propia."],
      ["Efectivo", "En la bodega, en ruta y en entregas locales."],
    ],
    credit:
      "El crédito a 15 o 30 días es común con abarroteras y negocios establecidos; con revendedoras lo normal es pago anticipado. El error clásico es dar crédito a un cliente nuevo por un pedido grande: las comercializadoras que cuidan su flujo exigen dos o tres compras pagadas antes de abrir una línea de crédito.",
    logistics:
      "En la zona metropolitana, reparto propio o entregas en punto de encuentro. Al interior, paqueterías como Estafeta, DHL, FedEx y otras con guías prepagadas para paquetes, y fletes o líneas de carga para pedidos grandes. Muchas comercializadoras ofrecen \"envío gratis a partir de cierto monto\" para subir el ticket promedio.",
    fiscal:
      "Muchos clientes de una comercializadora mexicana piden factura CFDI del SAT. El catálogo digital no timbra facturas: su trabajo es que el pedido llegue completo, con los datos del cliente. Lo recomendado es recibir el pedido por el catálogo, confirmarlo y facturar en tu sistema o portal de facturación.",
    tips: [
      "<strong>Publica la escala menudeo / medio mayoreo / mayoreo.</strong> Responde la pregunta más repetida antes de que la hagan.",
      "<strong>Dale a cada agente su propio enlace.</strong> El pedido le llega a él, queda atribuido y la comisión se calcula sola.",
      "<strong>Pide el comprobante desde el pedido.</strong> Que el cliente sepa cómo pagar (SPEI, OXXO) antes de confirmar.",
      "<strong>Usa \"envío gratis desde $X\".</strong> Es la palanca más simple para que el pedido promedio suba.",
    ],
    faqs: [
      {
        q: "¿Qué es el medio mayoreo y cómo se publica en un catálogo?",
        a: "El medio mayoreo es un escalón de precio intermedio entre el menudeo (pieza suelta) y el mayoreo (caja o volumen alto), pensado para revendedoras y negocios pequeños. En un catálogo digital se publica como precio por rango de cantidad: por ejemplo, de 1 a 5 piezas un precio, de 6 a 11 otro y desde 12 el de mayoreo.",
      },
      {
        q: "¿Cómo cobran las comercializadoras en México a clientes de otros estados?",
        a: "Principalmente por transferencia SPEI y depósito en OXXO o tiendas de conveniencia, con pago antes del envío. Los links de pago de Mercado Pago sirven para cobrar con tarjeta. El envío sale por paquetería con guía prepagada una vez confirmado el pago.",
      },
      {
        q: "¿El catálogo digital emite facturas CFDI?",
        a: "No. CatalogoHoy ordena pedidos, stock y cobros, pero la factura CFDI se timbra en tu sistema de facturación o en el portal del SAT. El pedido del catálogo, con los datos del cliente, sirve como base para facturar.",
      },
    ],
  },

  // ───────────────────────────── Argentina ─────────────────────────────
  {
    name: "Argentina",
    slug: "argentina",
    demonymF: "argentinas",
    metaWord: "comercializadoras",
    currency: "pesos argentinos",
    coverImage: "/blog/rack-ropa.jpg",
    bodyImage: "/blog/tablet-catalogo.jpg",
    metaDescription:
      "Cómo venden al por mayor las comercializadoras en Argentina: almacenes y kioscos, Once y Flores, listas que cambian, Mercado Pago, cheques y expresos.",
    excerpt:
      "Almacenes, kioscos, Once, Flores y listas de precios que se actualizan seguido: así venden las comercializadoras argentinas y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las comercializadoras argentinas abastecen almacenes, kioscos, autoservicios, dietéticas y revendedores de todo el país, con WhatsApp como canal principal de pedidos.",
      "Once y Flores (Avellaneda) en Buenos Aires son las grandes zonas mayoristas de ropa, bazar y accesorios.",
      "Las listas de precios cambian seguido: un catálogo que se actualiza en el mismo enlace evita reenviar listas y discutir precios viejos.",
      "Transferencia por alias o CVU, Mercado Pago y efectivo cubren el día a día; el cheque electrónico pesa en las ventas a plazo.",
      "Los expresos y transportes de carga llevan la mercadería al interior; Andreani, OCA y Correo Argentino resuelven los paquetes.",
    ],
    intro: [
      "Para entender <strong>cómo venden las comercializadoras en Argentina</strong> hay que mirar dos cosas: la lista de precios, que se actualiza más seguido que en casi cualquier otro país de la región, y el WhatsApp, por donde entran los pedidos de almacenes, kioscos y revendedores de todo el país. La comercializadora argentina que vende bien no es la que tiene la lista más linda, sino la que tiene la lista al día y responde rápido.",
      "En esta guía vemos a quién le venden las comercializadoras y distribuidoras argentinas, cómo manejan los cambios de precio, cómo cobran y venden a plazo, cómo despachan al interior y qué cambia cuando la lista se convierte en un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "En la Ciudad de Buenos Aires, Once concentra el mayorista de bazar, textil, juguetería y regalería, y la avenida Avellaneda en Flores es la referencia de la indumentaria al por mayor. Rosario, Córdoba, Mendoza y Tucumán tienen sus propios distribuidores que abastecen a sus regiones.",
      "La rutina de una comercializadora: el cliente pide la lista por WhatsApp, recibe un PDF o un Excel, arma el pedido a mano en un mensaje larguísimo, alguien lo transcribe, se confirma stock, se pasa el total y el cliente transfiere. Para el interior, la mercadería sale por expreso o transporte. Muchas comercializadoras tienen además viajantes que visitan clientes en su zona.",
    ],
    buyers: [
      ["Almacenes y autoservicios", "Reposición semanal de muchas referencias, sensibles a cada cambio de lista."],
      ["Kioscos y maxikioscos", "Pedidos frecuentes y chicos, muy dependientes de la entrega rápida."],
      ["Revendedores y emprendedores por redes", "Compran por curva o por pack para revender por Instagram y WhatsApp."],
      ["Dietéticas, ferreterías y comercios de rubro", "Catálogo largo, necesitan saber qué hay antes de pedir."],
    ],
    pains: [
      "<strong>La lista vieja que circula:</strong> mandaste la lista hace tres semanas y el cliente pide con esos precios.",
      "<strong>Rehacer el PDF con cada aumento:</strong> horas de diseño y reenvío cada vez que cambian los costos.",
      "<strong>Pedidos en un solo mensaje eterno:</strong> \"3 del 104, 6 del 210 en negro, 2 cajas del 55\" que hay que interpretar código por código.",
      "<strong>Cobros por conciliar:</strong> transferencias de distintos alias y CVU que hay que cruzar con cada pedido.",
    ],
    currencyNote:
      "Los precios van en pesos argentinos y la clave es la velocidad de actualización. Con un catálogo online no rehaces ningún PDF: aplicas un ajuste por porcentaje a una categoría entera (o a todo el catálogo) y el mismo enlace queda al día para todos tus clientes. En CatalogoHoy el ajuste masivo de precios por categoría hace exactamente eso en un par de minutos, y el cliente siempre pide con la lista vigente.",
    payments: [
      ["Transferencia por alias, CBU o CVU", "Inmediata y sin comisión entre cuentas, la más usada con clientes fijos."],
      ["Mercado Pago", "Link de pago, QR y dinero en cuenta; útil para cobrar con tarjeta."],
      ["Efectivo", "En el local mayorista y en entregas presenciales."],
      ["Cheque electrónico", "Habitual en ventas a plazo con comercios establecidos."],
    ],
    credit:
      "La venta a plazo existe, pero en un contexto de precios que cambian, cada día de plazo tiene un costo. Las comercializadoras que cuidan su margen dan plazos cortos, piden cheque o fijan condiciones claras (\"precio contado\" y \"precio a 30 días\") y solo abren cuenta corriente a clientes con historial de compras pagadas.",
    logistics:
      "En AMBA, reparto propio, moto-mensajería o retiro en el local. Para el interior, los expresos y transportes de carga son la forma habitual de mandar bultos; para paquetes, Andreani, OCA y Correo Argentino. Lo práctico es que el cliente elija en el pedido su transporte de confianza y el costo del envío quede claro desde el principio.",
    fiscal:
      "Muchos clientes de una comercializadora piden factura electrónica de ARCA (ex AFIP), A o B según su condición. El catálogo digital no emite facturas: su trabajo es que el pedido llegue completo y con los datos del cliente. Lo recomendado es recibir el pedido por el catálogo, confirmarlo y facturar en tu sistema habitual.",
    tips: [
      "<strong>Reemplaza el PDF por un enlace.</strong> El cliente siempre ve la lista vigente; tú dejas de reenviar archivos.",
      "<strong>Aplica los aumentos por categoría.</strong> Un porcentaje a toda la línea en lugar de editar producto por producto.",
      "<strong>Usa códigos y fotos en el catálogo.</strong> El cliente elige con la foto y el pedido llega con el nombre correcto, no con un número suelto.",
      "<strong>Deja que el cliente indique su expreso en el pedido.</strong> Menos mensajes de ida y vuelta al despachar al interior.",
    ],
    faqs: [
      {
        q: "¿Cómo actualizan los precios las comercializadoras argentinas sin reenviar la lista?",
        a: "Con un catálogo online en lugar de un PDF: el precio se cambia una vez y el mismo enlace queda actualizado para todos los clientes. En CatalogoHoy se puede aplicar un ajuste por porcentaje a una categoría completa, de modo que un aumento de costos se traslada a toda la línea en minutos.",
      },
      {
        q: "¿Dónde se compra al por mayor en Buenos Aires?",
        a: "Las zonas más conocidas son Once, para bazar, textil, juguetería y regalería, y la avenida Avellaneda en Flores, para indumentaria. Muchas de esas comercializadoras también venden por WhatsApp y envían al interior por expreso o transporte.",
      },
      {
        q: "¿Qué medios de pago usan los mayoristas en Argentina?",
        a: "Transferencia por alias, CBU o CVU para la mayoría de las ventas, Mercado Pago para cobrar con tarjeta o QR, efectivo en el local y cheque electrónico en las ventas a plazo. Conviene publicar los medios aceptados en el catálogo para que el cliente los conozca antes de pedir.",
      },
    ],
  },

  // ───────────────────────────── Perú ─────────────────────────────
  {
    name: "Perú",
    slug: "peru",
    demonymF: "peruanas",
    metaWord: "comercializadoras",
    currency: "soles",
    coverImage: "/blog/cliente-compras.jpg",
    bodyImage: "/blog/bolsas-regalo.jpg",
    metaDescription:
      "Cómo venden al por mayor las comercializadoras en Perú: bodegas, Gamarra y Mesa Redonda, Yape y Plin, envíos a provincia por agencia y comprobantes SUNAT.",
    excerpt:
      "Bodegas, Gamarra, Mesa Redonda, Yape y envíos por agencia: así venden las comercializadoras peruanas y cómo ordenar la venta con un catálogo.",
    keyPoints: [
      "La bodega es el gran cliente de las comercializadoras peruanas, junto con minimarkets, puestos de mercado y revendedores de provincia.",
      "Gamarra y Mesa Redonda en Lima son los centros mayoristas de textil, bazar y temporada; el revendedor compra ahí y cada vez más por WhatsApp.",
      "Yape y Plin dominan los cobros pequeños y medianos; la transferencia y el depósito cubren los pedidos grandes.",
      "Las agencias de transporte (Shalom, Olva, Marvisur y otras) llevan la mercadería a provincia con pago previo o en agencia.",
      "La boleta y la factura electrónica de SUNAT se emiten en tu sistema; el catálogo ordena el pedido.",
    ],
    intro: [
      "Para entender <strong>cómo venden las comercializadoras en Perú</strong> hay que empezar por la bodega: el negocio de barrio que está en cada esquina del país y que se abastece varias veces por semana. Detrás de ella hay distribuidores, mayoristas de mercado y comercializadoras que venden por ruta, por mostrador y, cada vez más, por WhatsApp con cobro por Yape.",
      "En esta guía vemos a quién le venden las comercializadoras y distribuidoras peruanas, cómo cobran, cómo envían a provincia y qué cambia cuando la lista de precios pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "En Lima, Gamarra concentra el comercio textil al por mayor; Mesa Redonda y el Mercado Central, el bazar, la juguetería y los productos de temporada; y el Gran Mercado Mayorista abastece de alimentos a la ciudad. Arequipa, Trujillo, Chiclayo y Huancayo tienen sus propios centros mayoristas para el sur, el norte y el centro.",
      "La venta de una comercializadora combina mostrador (el cliente llega, elige y se lleva), ruta (el vendedor visita bodegas y minimarkets) y WhatsApp (el revendedor de provincia pide por fotos, paga por Yape o depósito y recibe por agencia). Ese tercer frente es el que más crece y el que más desorden genera.",
    ],
    buyers: [
      ["Bodegas", "Reposición frecuente de muchas referencias en pocas unidades; pagan por Yape o en efectivo."],
      ["Minimarkets y puestos de mercado", "Pedidos más grandes, algunos con factura y crédito corto."],
      ["Revendedores de provincia", "Piden por WhatsApp, pagan antes y reciben por agencia de transporte."],
      ["Emprendedores por redes", "Compran por docena o por serie para revender por Instagram, TikTok y WhatsApp."],
    ],
    pains: [
      "<strong>El pedido por fotos:</strong> el revendedor manda veinte capturas de la mercadería y hay que reconstruir el pedido a mano.",
      "<strong>Yapes por verificar:</strong> decenas de capturas al día que hay que cruzar con la cuenta antes de despachar.",
      "<strong>El precio \"por interno\":</strong> el comprador peruano compara mucho, y quien no publica el precio queda fuera.",
      "<strong>Mercadería que ya no hay:</strong> se ofrece por WhatsApp algo que se vendió en el mostrador esa misma mañana.",
    ],
    currencyNote:
      "Los precios van en soles (S/) y conviene publicarlos completos, con la escala por cantidad: por unidad, por docena, por serie o por caja. El comprador peruano compara entre varios proveedores antes de decidir; con el precio visible entras en esa comparación, y con la escala a la vista el cliente ve cuánto ahorra si lleva más.",
    payments: [
      ["Yape", "El método más usado del país para pagos pequeños y medianos, prácticamente universal."],
      ["Plin", "La alternativa interbancaria; muchas comercializadoras aceptan ambos."],
      ["Transferencia y depósito", "BCP, Interbank, BBVA y otros, para pedidos grandes y clientes de provincia."],
      ["Efectivo", "En mostrador y en la ruta de bodegas."],
    ],
    credit:
      "Con bodegas y minimarkets fijos se da crédito corto, de una semana o hasta la siguiente visita. Con revendedores de provincia lo normal es pago adelantado antes de enviar a la agencia. Llevar el control de quién debe qué, sin depender del cuaderno, es lo que separa a la comercializadora ordenada de la que pierde plata en cobranzas.",
    logistics:
      "En Lima, reparto propio, motorizados o retiro en el local. A provincia, las agencias de transporte de carga como Shalom, Olva Courier, Marvisur y otras son el estándar: el cliente indica la agencia y la sede de destino, paga antes o en agencia, y recoge su encomienda. Publicar tus agencias habituales y días de envío ahorra muchos mensajes.",
    fiscal:
      "La boleta y la factura electrónica de SUNAT son obligatorias para los negocios formales. El catálogo digital no emite comprobantes: su trabajo es que el pedido llegue completo y con los datos del cliente (incluido el RUC si pide factura). Lo recomendado es recibir el pedido por el catálogo, confirmarlo y emitir el comprobante en tu sistema.",
    tips: [
      "<strong>Publica la escala por docena y por serie.</strong> El revendedor calcula su margen sin preguntar.",
      "<strong>Pon tus métodos de pago en el catálogo.</strong> Yape, Plin y cuenta bancaria visibles antes de que el cliente confirme.",
      "<strong>Pide la agencia y la sede en el pedido.</strong> Los envíos a provincia salen sin ida y vuelta.",
      "<strong>Un solo inventario para mostrador y WhatsApp.</strong> Si se vende en tienda, deja de ofrecerse por chat automáticamente.",
    ],
    faqs: [
      {
        q: "¿Cómo envían mercadería las comercializadoras peruanas a provincia?",
        a: "Por agencias de transporte de carga como Shalom, Olva Courier o Marvisur. El cliente indica la agencia y la sede de destino, normalmente paga antes por Yape o transferencia, y recoge su encomienda en la agencia. Publicar las agencias y los días de envío en el catálogo ahorra muchas consultas.",
      },
      {
        q: "¿Se puede cobrar con Yape en un catálogo digital?",
        a: "Sí. En CatalogoHoy configuras Yape, Plin y tus cuentas bancarias como métodos de pago; el cliente los ve al hacer el pedido y paga antes de que despaches. La verificación del pago se hace en tu cuenta, como siempre, pero el pedido ya llega ordenado con el total.",
      },
      {
        q: "¿Dónde compran al por mayor los negocios en Lima?",
        a: "Gamarra para textil, Mesa Redonda y el Mercado Central para bazar, juguetería y temporada, y el Gran Mercado Mayorista para alimentos. Muchas comercializadoras de esas zonas venden también por WhatsApp a revendedores de todo el país.",
      },
    ],
  },

  // ───────────────────────────── Chile ─────────────────────────────
  {
    name: "Chile",
    slug: "chile",
    demonymF: "chilenas",
    metaWord: "comercializadoras",
    currency: "pesos chilenos",
    coverImage: "/blog/equipo-computadora.jpg",
    bodyImage: "/blog/tienda-ropa.jpg",
    metaDescription:
      "Cómo venden al por mayor las comercializadoras en Chile: almacenes, Meiggs y Lo Valledor, transferencias, factura SII a 30 días y despachos a regiones.",
    excerpt:
      "Almacenes, botillerías, Meiggs y despachos a regiones: así venden las comercializadoras chilenas y cómo ordenar los pedidos con un catálogo digital.",
    keyPoints: [
      "Las comercializadoras chilenas venden a almacenes de barrio, minimarkets, botillerías, ferias y revendedores, con WhatsApp como canal de pedidos cada vez más fuerte.",
      "El barrio Meiggs en Santiago es la referencia del mayorista de bazar, temporada e importados; Lo Valledor, de frutas y verduras.",
      "La transferencia bancaria es el cobro por defecto; las ventas con factura a 30 días son habituales con clientes formales.",
      "Chilexpress, Starken y Blue Express llevan los pedidos a regiones; los puntos de retiro abaratan el despacho.",
      "La factura electrónica del SII se emite en tu sistema; el catálogo ordena el pedido.",
    ],
    intro: [
      "Para entender <strong>cómo venden las comercializadoras en Chile</strong> hay que considerar un cliente exigente y bancarizado: el almacén de barrio o el minimarket que quiere ver precio, stock y costo de despacho antes de decidir, y que paga por transferencia sin problemas si la información está clara. La comercializadora chilena que gana es la que responde con orden, no la que responde más mensajes.",
      "En esta guía vemos a quién le venden las comercializadoras y distribuidoras chilenas, cómo cobran y dan plazo, cómo despachan a regiones y qué cambia cuando la lista de precios se convierte en un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "En Santiago, el barrio Meiggs concentra el comercio mayorista de bazar, juguetería, artículos de temporada e importados, y Lo Valledor es la gran feria mayorista de frutas y verduras. Valparaíso, Concepción, Temuco y Antofagasta tienen distribuidores propios que cubren sus regiones.",
      "Una comercializadora típica combina venta en bodega o local, vendedores que visitan clientes y pedidos por WhatsApp y correo. Los clientes formales (minimarkets, empresas, negocios de rubro) compran con factura y plazo; los revendedores y emprendedores pagan por transferencia antes del despacho.",
    ],
    buyers: [
      ["Almacenes de barrio y minimarkets", "Reposición semanal, piden factura y valoran el despacho a domicilio."],
      ["Botillerías y negocios de rubro", "Catálogo largo, necesitan stock confirmado antes de pedir."],
      ["Feriantes y revendedores", "Compran por bulto o por pack, pagan contado y retiran o reciben en el día."],
      ["Clientes de regiones", "Piden a distancia, pagan por transferencia y reciben por courier o en sucursal."],
    ],
    pains: [
      "<strong>Cotizaciones a mano:</strong> cada cliente pide una cotización con precios, despacho y plazo que alguien arma uno por uno.",
      "<strong>Stock por confirmar:</strong> el cliente quiere saber si hay antes de pagar, y la respuesta depende de ir a la bodega.",
      "<strong>Despachos a regiones sin tarifa clara:</strong> cada envío se cotiza aparte y el pedido se enfría.",
      "<strong>Pedidos repartidos entre WhatsApp, correo y teléfono:</strong> consolidarlos al final del día toma horas.",
    ],
    currencyNote:
      "Los precios van en pesos chilenos, sin decimales, y conviene indicar si incluyen IVA: el cliente formal lo pregunta siempre. Publica la escala por volumen (por unidad, por pack, por caja) y el costo de despacho por zona: el comprador chileno espera claridad total antes de decidir, y la comercializadora que se la da cierra más rápido.",
    payments: [
      ["Transferencia bancaria", "Inmediata y gratuita, el método por defecto entre negocios."],
      ["Links de pago y tarjeta", "Para cobrar con débito o crédito sin terminal física."],
      ["Billeteras digitales", "Populares entre emprendedores y compradores jóvenes."],
      ["Factura a plazo", "Habitual con clientes formales: pago a 30 días contra factura."],
    ],
    credit:
      "Con clientes formales, la venta con factura a 30 días es una práctica habitual. Para que no se convierta en un problema de flujo, las comercializadoras ordenadas fijan cupos por cliente, abren plazo solo a quien ya compró y pagó, y piden pago anticipado a los clientes nuevos.",
    logistics:
      "En Santiago, despacho propio por comunas o retiro en bodega. A regiones, Chilexpress, Starken y Blue Express cubren casi todo el territorio, y el retiro en sucursal abarata el costo para el cliente. Publicar tarifas o zonas de despacho evita cotizar cada envío a mano.",
    fiscal:
      "En Chile la factura y la boleta electrónicas del SII son la norma. El catálogo digital no las emite: su trabajo es que el pedido llegue completo, con los datos del cliente (incluido el RUT si pide factura). Lo recomendado es recibir el pedido por el catálogo, confirmarlo y emitir el documento en tu sistema de facturación.",
    tips: [
      "<strong>Indica si tus precios incluyen IVA.</strong> Te ahorras la primera pregunta de cada cliente formal.",
      "<strong>Publica tarifas de despacho por zona.</strong> El cliente de regiones decide sin esperar una cotización.",
      "<strong>Deja que el cliente arme su cotización.</strong> El pedido del catálogo, con cantidades y total, sirve como cotización formal.",
      "<strong>Ten un solo inventario para bodega y WhatsApp.</strong> Lo que se vende en el local deja de ofrecerse en línea.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las comercializadoras en Chile a almacenes y minimarkets?",
        a: "Combinan vendedores que visitan clientes con pedidos por WhatsApp, correo o teléfono. Los clientes formales suelen comprar con factura y pago a 30 días, y reciben despacho a domicilio. Un catálogo digital permite que el almacén arme su pedido con precios y stock al día, sin esperar cotización.",
      },
      {
        q: "¿Cómo despachan a regiones las comercializadoras chilenas?",
        a: "Por couriers como Chilexpress, Starken y Blue Express, con entrega a domicilio o retiro en sucursal, que suele ser más barato. Lo habitual es cobrar por transferencia antes del despacho y publicar las tarifas por zona para que el cliente conozca el costo total desde el principio.",
      },
      {
        q: "¿El catálogo digital emite facturas del SII?",
        a: "No. CatalogoHoy ordena pedidos, stock y cobros, pero la factura electrónica se emite en tu sistema de facturación o en el portal del SII. El pedido del catálogo sirve como base para emitirla sin volver a transcribir nada.",
      },
    ],
  },

  // ───────────────────────── República Dominicana ─────────────────────────
  {
    name: "República Dominicana",
    slug: "republica-dominicana",
    demonymF: "dominicanas",
    metaWord: "distribuidoras",
    currency: "pesos dominicanos",
    coverImage: "/blog/emprendedora.jpg",
    bodyImage: "/blog/vendedor-mostrador.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en República Dominicana: colmados, la avenida Duarte, transferencias, crédito al colmadero y comprobantes fiscales DGII.",
    excerpt:
      "Colmados, la avenida Duarte, rutas de preventa y pedidos por WhatsApp: así venden las distribuidoras dominicanas y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "El colmado es el gran cliente de las distribuidoras dominicanas: compra varias veces por semana, a crédito corto y cada vez más por WhatsApp.",
      "La avenida Duarte en Santo Domingo y los mayoristas de Santiago abastecen a colmados, salones, ferreterías y revendedores de todo el país.",
      "Transferencia bancaria, depósito y efectivo contra entrega cubren casi todos los cobros.",
      "El crédito al colmadero hasta la próxima visita es la norma; el control de cartera es donde se gana o se pierde.",
      "Los comprobantes fiscales de la DGII se emiten en tu sistema; el catálogo ordena el pedido.",
    ],
    intro: [
      "Para entender <strong>cómo venden las distribuidoras en República Dominicana</strong> hay que entrar a un colmado: el negocio de barrio que vende de todo, que fía a sus clientes y que se reabastece varias veces por semana. Detrás de cada colmado hay distribuidoras y comercializadoras que venden por ruta, por mostrador y cada vez más por WhatsApp.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras dominicanas, cómo cobran y dan crédito, cómo reparten y qué cambia cuando la lista de precios se convierte en un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "En Santo Domingo, la avenida Duarte y sus alrededores son el gran centro de comercio mayorista y al detalle de ropa, calzado, bazar y mercancía general; Santiago de los Caballeros y San Francisco de Macorís tienen sus propios mayoristas para el Cibao.",
      "La distribuidora dominicana trabaja con preventa y reparto: el vendedor recorre colmados, toma el pedido y el camión entrega después; en paralelo, el WhatsApp del negocio recibe pedidos de colmaderos que se quedaron sin algo, de salones y de revendedores que venden por Instagram.",
    ],
    buyers: [
      ["Colmados", "Pedidos frecuentes de muchas referencias, crédito corto y entrega en el local."],
      ["Salones, ferreterías y farmacias", "Catálogo de rubro, reposición regular y necesidad de saber qué hay."],
      ["Revendedores por Instagram y WhatsApp", "Compran por docena o por paquete para revender en redes."],
      ["Supermercados pequeños y negocios formales", "Pedidos más grandes, piden comprobante fiscal y plazo."],
    ],
    pains: [
      "<strong>El pedido por nota de voz:</strong> el colmadero dicta el pedido mientras atiende y alguien tiene que transcribirlo.",
      "<strong>Precios que cambian sin aviso:</strong> el colmadero pide con la lista vieja y el reclamo llega en la entrega.",
      "<strong>Cartera en la libreta:</strong> quién debe, cuánto y desde cuándo depende de la memoria del vendedor.",
      "<strong>Mercancía que no hay:</strong> se confirma un pedido y en el almacén faltan cajas.",
    ],
    currencyNote:
      "Los precios van en pesos dominicanos (RD$) y conviene publicarlos visibles con la escala por cantidad: unidad, paquete, caja o fardo. Un catálogo con el precio a la vista responde la pregunta que el colmadero hace en cada pedido y deja la conversación para lo que de verdad importa: cuándo llega y cómo paga.",
    payments: [
      ["Transferencia bancaria", "Banreservas, Popular, BHD y otros; la más usada con clientes fijos."],
      ["Depósito", "Para clientes que no usan banca en línea."],
      ["Efectivo contra entrega", "El método de confianza en la ruta de colmados."],
      ["Tarjeta por link de pago", "Útil con clientes de otras ciudades y negocios formales."],
    ],
    credit:
      "El crédito al colmadero hasta la próxima visita (una o dos semanas) es parte del negocio: el colmado fía a sus vecinos y necesita que su proveedor le fíe a él. Funciona cuando hay cupo por cliente, plazo fijo y un registro de pedidos y pagos que no dependa de la libreta del vendedor.",
    logistics:
      "En Santo Domingo y Santiago, reparto propio por rutas y entrega en el local del cliente, a veces en motor para pedidos pequeños. Hacia el interior, couriers como Vimenpaq y otros servicios de mensajería, además de las encomiendas en las líneas de autobuses interurbanos. Publicar tus días de ruta por sector ahorra muchas consultas.",
    fiscal:
      "Los negocios formales necesitan comprobantes fiscales (NCF o e-CF) según las normas de la DGII. El catálogo digital no los emite: su trabajo es que el pedido llegue completo y con los datos del cliente (incluido el RNC si lo pide). Lo recomendado es recibir el pedido por el catálogo, confirmarlo y emitir el comprobante en tu sistema.",
    tips: [
      "<strong>Manda el enlace a todos tus colmados.</strong> El pedido de mitad de semana llega escrito y ordenado, no en nota de voz.",
      "<strong>Publica la escala por caja y por fardo.</strong> El colmadero ve cuánto ahorra si completa la caja.",
      "<strong>Activa contado y crédito en el pedido.</strong> Que el cliente indique cómo va a pagar desde el principio.",
      "<strong>Ten tus días de ruta por sector a la vista.</strong> Ordena el reparto y las expectativas del cliente.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras dominicanas a los colmados?",
        a: "Con preventa y reparto: un vendedor visita el colmado, toma el pedido y el camión entrega después, normalmente con crédito hasta la próxima visita. Cada vez más colmaderos piden también por WhatsApp entre visitas, y un catálogo digital permite que ese pedido llegue escrito, con cantidades y total.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en República Dominicana?",
        a: "Transferencia bancaria con clientes fijos, depósito para quienes no usan banca en línea, efectivo contra entrega en la ruta de colmados y links de pago con tarjeta para clientes de otras ciudades. Conviene publicar los métodos aceptados en el catálogo para que el cliente los vea antes de pedir.",
      },
      {
        q: "¿El catálogo digital emite comprobantes fiscales de la DGII?",
        a: "No. CatalogoHoy ordena pedidos, stock y cobros, pero los comprobantes fiscales (NCF o e-CF) se emiten en tu sistema de facturación. El pedido del catálogo, con los datos del cliente, sirve como base para emitirlos.",
      },
    ],
  },
  // ───────────────────────────── Panamá ─────────────────────────────
  {
    name: "Panamá",
    slug: "panama",
    demonymF: "panameñas",
    metaWord: "distribuidoras",
    currency: "dólares",
    date: "2026-12-06",
    coverImage: "/blog/compras-bolsas.jpg",
    bodyImage: "/blog/tienda-abierta.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Panamá: minisúper y abarroterías, precios en dólares, Yappy y ACH, crédito, envíos al interior y factura electrónica.",
    excerpt:
      "Minisúper, fondas, Zona Libre, Yappy y envíos al interior: así venden al mayor las distribuidoras en Panamá y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las distribuidoras en Panamá abastecen sobre todo a minisúper, abarroterías, fondas, farmacias, ferreterías y revendedores, y casi todo se coordina por WhatsApp.",
      "El dólar es la moneda de uso diario, así que la lista de precios es un solo número, sin tasas ni conversiones.",
      "Yappy y la transferencia ACH dominan los cobros; el efectivo contra entrega y el cheque siguen presentes en ruta y con clientes empresariales.",
      "La mercancía sale de la capital hacia el interior (Chiriquí, Azuero, Veraguas, Coclé) por reparto propio, couriers y encomiendas en bus.",
      "Muchos clientes piden factura con RUC: el catálogo ordena el pedido y tu sistema de facturación o impresora fiscal emite el comprobante.",
    ],
    intro: [
      "Para entender cómo trabajan las <strong>distribuidoras en Panamá</strong> hay que mirar dos mundos a la vez: el de la Zona Libre de Colón, que mueve mercancía hacia toda la región, y el del minisúper de la esquina, que pide por WhatsApp cuando se le acaba el arroz o el detergente. Entre esos dos extremos viven cientos de comercializadoras y distribuidoras panameñas que compran al importador y venden por caja, por fardo o por docena a los negocios de barrio.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Panamá, cómo cotizan y cobran, cómo dan crédito, cómo llegan al interior y qué cambia cuando la lista de precios deja de ser un PDF reenviado y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista panameño se concentra en la ciudad de Panamá y sus alrededores: las bodegas de la vía Tocumen, Juan Díaz, Los Pueblos, la zona de Calidonia y la Avenida Central, y Merca Panamá para los productos frescos. La Zona Libre de Colón funciona como centro de importación y reexportación: muchas distribuidoras locales compran ahí o a importadores que traen de ella, y luego nacionalizan la mercancía para venderla en el mercado interno. En el interior, ciudades como David, Santiago, Chitré, Penonomé y La Chorrera tienen sus propios mayoristas que abastecen a los pueblos vecinos.",
      "La rutina de una distribuidora panameña es parecida en todos los rubros: vendedores que visitan minisúper y abarroterías con la lista en el teléfono, un WhatsApp del negocio que recibe pedidos de reposición durante todo el día, alguien en oficina que consolida, revisa existencias y arma la ruta, y un camión o panel que sale temprano. Los clientes del interior piden por chat, pagan por Yappy o ACH y reciben la mercancía por courier o encomienda.",
    ],
    buyers: [
      ["Minisúper y abarroterías de barrio", "Pedidos semanales de muchas referencias en pocas unidades; compran por caja o fardo y valoran el crédito corto."],
      ["Fondas, restaurantes y hoteles", "Reposición frecuente de insumos y desechables; en zonas turísticas el volumen sube en temporada alta."],
      ["Farmacias, ferreterías y tiendas de rubro", "Catálogo largo con cientos de referencias; necesitan saber qué hay en stock antes de pedir."],
      ["Revendedores por Instagram y WhatsApp", "Compran por docena o por paquete para revender y quieren fotos y precios que puedan reenviar."],
    ],
    pains: [
      "<strong>La lista en PDF que nadie actualiza:</strong> cambian los costos del importador, subes precios y el minisúper sigue pidiendo con la lista del mes pasado.",
      "<strong>El pedido por nota de voz:</strong> el dueño del minisúper dicta el pedido mientras atiende y alguien tiene que transcribirlo sin equivocarse de presentación.",
      "<strong>Cobros por confirmar:</strong> capturas de Yappy y comprobantes de ACH que hay que cruzar uno por uno antes de soltar la mercancía.",
      "<strong>El interior sin vendedor:</strong> los clientes de Chiriquí o Azuero dependen de fotos sueltas y audios para armar su pedido.",
      "<strong>Stock que no cuadra:</strong> se confirma una caja que ya se vendió a otro cliente esa misma mañana.",
    ],
    currencyNote:
      "En Panamá el dólar circula como moneda de uso diario junto al balboa, que vale lo mismo, así que la lista de precios es un solo número en dólares, sin tasas ni conversiones. Aprovéchalo: publica todos tus precios visibles, con la escala de mayoreo a la vista (por unidad, por docena, por caja o por fardo). Ten en cuenta el ITBMS al definir si tus precios se muestran con impuesto incluido o no, y dilo claro en el catálogo para evitar discusiones al facturar. El cliente que compara entre distribuidoras te incluye en la comparación solo si ve el número; el \"precio por interno\" te deja fuera.",
    payments: [
      ["Yappy", "El cobro del día a día con minisúper y revendedores; se confirma el pago en la app antes de despachar."],
      ["Transferencia ACH", "Para montos mayores y clientes empresariales; conviene pedir el nombre del titular para conciliar."],
      ["Efectivo contra entrega", "Sigue siendo el método de confianza en la ruta de barrio y en pueblos del interior."],
      ["Cheque", "Presente con clientes empresariales, hoteles y pedidos grandes a crédito."],
    ],
    credit:
      "El crédito de 15 a 30 días es habitual con minisúper y clientes fijos, y con negocios formales puede llegar a 45 días. El riesgo está en la cartera que vive en la libreta del vendedor: saber quién debe, cuánto y desde cuándo, y no volver a fiar a quien tiene facturas vencidas. Las distribuidoras que mejor cobran dan crédito solo a clientes con historial y cortan el despacho cuando el saldo pasa del cupo.",
    logistics:
      "En la capital, Colón, La Chorrera y Arraiján se reparte con camión o panel propio por rutas fijas (\"los martes, San Miguelito y Las Cumbres\"). Hacia el interior, las distribuidoras panameñas combinan couriers nacionales como Uno Express y Fletes Chavale con las encomiendas en los buses que salen de la terminal de Albrook, que siguen siendo una forma rápida de mandar un bulto a David o a Chitré. Publicar tus días de despacho por provincia evita cotizar cada envío a mano.",
    fiscal:
      "Los minisúper formales, hoteles, restaurantes y empresas suelen pedir factura con su RUC, emitida según las normas de la DGI: factura electrónica (que se ha ido haciendo obligatoria por etapas) o impresora fiscal, según tu caso. El catálogo digital ordena los pedidos y los cobros, pero <strong>no emite la factura</strong>: el flujo sano es recibir el pedido completo por el catálogo, con los datos del cliente, confirmarlo y facturarlo en tu sistema habitual.",
    tips: [
      "<strong>Reemplaza el PDF por un enlace.</strong> El catálogo se actualiza en el mismo link: cuando cambia el costo del importador, todos tus clientes ven el precio nuevo sin que reenvíes nada.",
      "<strong>Pon la escala por caja y por fardo a la vista.</strong> El dueño del minisúper ve cuánto ahorra si completa la caja y redondea hacia arriba.",
      "<strong>Publica tus métodos de pago y si el precio incluye ITBMS.</strong> Así el cliente sabe cuánto y cómo paga antes de confirmar.",
      "<strong>Ten tus días de despacho por provincia a la vista.</strong> Ahorra decenas de mensajes por semana con los clientes del interior.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Panamá a los minisúper?",
        a: "Con vendedores que visitan los minisúper y abarroterías por ruta, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión propio en la capital y por courier o encomienda en el interior. Un catálogo digital permite que el pedido de WhatsApp llegue escrito, con cantidades, total y datos de entrega.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Panamá?",
        a: "Yappy para el día a día con minisúper y revendedores, transferencia ACH para montos mayores, efectivo contra entrega en la ruta y cheque con clientes empresariales. Conviene publicar los métodos aceptados en el catálogo y confirmar cada pago antes de despachar.",
      },
      {
        q: "¿Puedo vender en Panamá mercancía comprada en la Zona Libre de Colón?",
        a: "Sí, pero la mercancía de la Zona Libre está pensada para reexportación: para venderla dentro de Panamá hay que nacionalizarla y pagar los impuestos de importación que correspondan. Muchas distribuidoras locales compran a importadores que ya hicieron ese trámite. Consulta con tu agente de aduanas o contador antes de vender al mercado interno.",
      },
    ],
  },
  // ───────────────────────────── Guatemala ─────────────────────────────
  {
    name: "Guatemala",
    slug: "guatemala",
    demonymF: "guatemaltecas",
    metaWord: "distribuidoras",
    currency: "quetzales",
    date: "2026-12-09",
    coverImage: "/blog/tablet-catalogo.jpg",
    bodyImage: "/blog/equipo-trabajando.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Guatemala: tiendas de barrio y depósitos, precios en quetzales, transferencias, crédito, envíos y FEL.",
    excerpt:
      "La Terminal, CENMA, tiendas de barrio y envíos al interior: así venden al mayor las distribuidoras en Guatemala y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las distribuidoras en Guatemala abastecen sobre todo a tiendas de barrio, depósitos, abarroterías, comedores, farmacias y revendedores, y la reposición se coordina por WhatsApp.",
      "Los precios se manejan en quetzales; conviene publicar la escala por unidad, docena, caja o fardo y aclarar si incluyen IVA.",
      "La transferencia y el depósito bancario dominan los cobros, junto al efectivo contra entrega en la ruta y el cheque con clientes formales.",
      "La mercancía sale de la capital hacia los departamentos por reparto propio, couriers como Guatex y Cargo Expreso, y fletes de confianza.",
      "Los negocios formales piden factura electrónica FEL con su NIT: el catálogo ordena el pedido y tu certificador FEL emite el documento.",
    ],
    intro: [
      "Las <strong>distribuidoras en Guatemala</strong> trabajan entre dos realidades: las bodegas y mercados mayoristas de la capital, como La Terminal en la zona 4 y la Central de Mayoreo (CENMA) en la zona 12, y miles de tiendas de barrio en todo el país que piden por WhatsApp cuando se les acaba el aceite, las aguas o el jabón. En medio están las comercializadoras y distribuidoras guatemaltecas que compran al fabricante o al importador y venden por caja, por fardo o por docena.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Guatemala, cómo cotizan en quetzales, cómo cobran y dan crédito, cómo llegan a los departamentos, qué pasa con la factura FEL y qué cambia cuando la lista de precios deja de ser una foto o un PDF reenviado y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista guatemalteco se concentra en la Ciudad de Guatemala y sus municipios vecinos (Mixco, Villa Nueva, San Miguel Petapa). La Terminal y CENMA mueven abarrotes, granos y productos frescos; la zona 1, la Sexta Avenida y la 18 calle concentran mayoristas de ropa, calzado, plásticos, piñatería y variedades; y en los alrededores de la capital hay bodegas de distribuidoras de consumo masivo, licores, limpieza y ferretería. En el interior, Quetzaltenango, Escuintla, Huehuetenango, Cobán, Chimaltenango y los días de mercado de pueblos como San Francisco El Alto funcionan como polos mayoristas para sus regiones.",
      "Un día típico se parece en casi todos los rubros: preventistas que visitan tiendas y depósitos con la lista en el teléfono, un WhatsApp del negocio que recibe pedidos de reposición desde temprano, alguien en la oficina que consolida, revisa existencias y arma la ruta, y un camión que sale a repartir al día siguiente. Los clientes de los departamentos piden por chat, pagan por transferencia o depósito y reciben la mercancía por courier o por flete.",
      "En Guatemala el término <em>depósito</em> se usa para muchos negocios que venden al por mayor y al detalle a la vez. Eso hace que una misma distribuidora le venda a otro depósito, que a su vez abastece a las tiendas de su aldea: dos niveles de mayoreo con precios distintos que conviene tener bien separados.",
    ],
    buyers: [
      ["Tiendas de barrio y abarroterías", "Pedidos semanales de muchas referencias en pocas unidades; compran por caja o fardo y valoran el crédito corto y la entrega en ruta."],
      ["Depósitos del interior", "Compran volumen para revender en su municipio; comparan precio por caja y necesitan saber qué hay disponible antes de mandar el flete."],
      ["Comedores, cafeterías y restaurantes", "Reposición frecuente de insumos y desechables, muchas veces con entrega el mismo día o el siguiente."],
      ["Revendedores por Facebook, Instagram y WhatsApp", "Compran por docena o por paquete y quieren fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista en foto o PDF que nadie actualiza:</strong> sube el costo del proveedor, ajustas precios y la tienda sigue pidiendo con la lista de hace dos meses.",
      "<strong>El pedido dictado por audio:</strong> la dueña de la tienda manda una nota de voz mientras atiende y alguien tiene que transcribirla sin confundir presentaciones.",
      "<strong>Comprobantes por cuadrar:</strong> fotos de boletas de depósito y capturas de transferencias que hay que revisar una por una antes de despachar.",
      "<strong>Los departamentos sin vendedor:</strong> los clientes de Petén, Izabal o Huehuetenango dependen de fotos sueltas y llamadas para armar su pedido.",
      "<strong>Stock que no cuadra:</strong> se confirma un fardo que ya se vendió a otro cliente esa misma mañana, y el reclamo llega cuando el camión ya salió.",
    ],
    currencyNote:
      "En Guatemala la lista de precios se maneja en quetzales (Q), aunque algunos productos importados se cotizan en dólares a nivel de proveedor. Para tus clientes, lo más claro es un solo precio en quetzales por presentación, con la escala de mayoreo a la vista: por unidad, por docena, por caja o por fardo. Define si tus precios incluyen el IVA y dilo en el catálogo, porque la tienda que compra como consumidor final y el negocio que pide factura con NIT hacen cuentas distintas. Si le vendes a la vez a depósitos y a tiendas, separa los niveles con rangos de cantidad: el que compra diez cajas no debería pagar lo mismo que el que compra una.",
    payments: [
      ["Transferencia bancaria", "El cobro principal con clientes fijos; Banrural, Banco Industrial y BAM concentran la mayoría de cuentas de los comerciantes."],
      ["Depósito bancario", "Muy usado por tiendas del interior sin banca en línea; el cliente manda la foto de la boleta y se confirma antes de despachar."],
      ["Efectivo contra entrega", "El método de confianza en la ruta de barrio, en el primer pedido y en pueblos alejados."],
      ["Cheque", "Presente con empresas, supermercados regionales y pedidos grandes a crédito."],
    ],
    credit:
      "El crédito de 15 a 30 días es habitual con tiendas y depósitos de confianza, y con empresas formales puede estirarse más. El riesgo está en la cartera que vive en la libreta o en la memoria del preventista: saber quién debe, cuánto y desde cuándo, y no volver a despachar a crédito a quien tiene saldos vencidos. Las distribuidoras que mejor cobran dan crédito solo después de varias compras al contado, fijan un cupo por cliente y aprovechan la visita de ruta para cobrar lo pendiente.",
    logistics:
      "En la capital y municipios cercanos se reparte con camión o panel propio por rutas fijas (\"los lunes, Mixco y Villa Nueva\"). Hacia los departamentos, las distribuidoras guatemaltecas combinan couriers como Guatex y Cargo Expreso para bultos y cajas, fletes de confianza o transportistas que hacen la ruta al occidente o al oriente para pedidos grandes, y el depósito del cliente como punto de entrega en aldeas sin dirección exacta. Publicar tus días de despacho por departamento y un pedido mínimo para envío evita cotizar cada pedido a mano.",
    fiscal:
      "En Guatemala la factura se emite como Factura Electrónica en Línea (FEL) a través de un certificador autorizado por la SAT, con el NIT del cliente o como consumidor final (CF). Las empresas, supermercados y negocios formales casi siempre la piden con su NIT. Si estás inscrito como pequeño contribuyente, el régimen y la forma de facturar cambian, así que confírmalo con tu contador. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: el flujo sano es recibir el pedido completo por el catálogo, con NIT y datos del cliente, confirmarlo y facturarlo en tu sistema o con tu certificador FEL.",
    tips: [
      "<strong>Cambia la foto de la lista por un enlace.</strong> El catálogo se actualiza en el mismo link: cuando sube el costo del proveedor, todas tus tiendas ven el precio nuevo sin que reenvíes nada.",
      "<strong>Separa el precio de tienda y el de depósito con rangos de cantidad.</strong> Quien compra por volumen ve su precio sin negociar por chat, y quien compra poco ve cuánto ahorra si completa la caja.",
      "<strong>Pide el NIT en el pedido.</strong> Así facturas con FEL sin volver a escribirle al cliente para preguntar a nombre de quién va.",
      "<strong>Publica tus días de despacho por departamento.</strong> El cliente de Xela o de Cobán sabe cuándo le llega y arma su pedido para ese día.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Guatemala a las tiendas de barrio?",
        a: "Con preventistas que visitan las tiendas por ruta y toman el pedido, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión propio en la capital y por courier o flete en los departamentos. Un catálogo digital hace que el pedido de WhatsApp llegue escrito, con cantidades, total y datos de entrega.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Guatemala?",
        a: "Transferencia bancaria con clientes fijos, depósito bancario con tiendas del interior sin banca en línea, efectivo contra entrega en la ruta y cheque con empresas. Conviene publicar los métodos aceptados en el catálogo y confirmar cada pago antes de despachar.",
      },
      {
        q: "¿Una distribuidora en Guatemala tiene que emitir factura FEL?",
        a: "Sí, en Guatemala la factura se emite de forma electrónica (FEL) por medio de un certificador autorizado por la SAT, con el NIT del cliente o como consumidor final. El régimen exacto depende de cómo estés inscrito, por ejemplo como pequeño contribuyente, así que confírmalo con tu contador. Un catálogo digital no reemplaza la FEL: ordena el pedido para que lo factures después.",
      },
    ],
  },
  // ───────────────────────────── Costa Rica ─────────────────────────────
  {
    name: "Costa Rica",
    slug: "costa-rica",
    demonymF: "costarricenses",
    metaWord: "distribuidoras",
    currency: "colones",
    date: "2026-12-12",
    coverImage: "/blog/vendedor-mostrador.jpg",
    bodyImage: "/blog/equipo-computadora.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Costa Rica: pulperías y minisúper, precios en colones, SINPE Móvil, crédito, encomiendas y factura electrónica.",
    excerpt:
      "Pulperías, sodas, CENADA y encomiendas a las provincias: así venden al mayor las distribuidoras en Costa Rica y cómo ordenarlo con un catálogo.",
    keyPoints: [
      "Las distribuidoras en Costa Rica abastecen sobre todo a pulperías, minisúper, sodas, hoteles y revendedores, y la reposición entre visitas se pide por WhatsApp.",
      "Los precios se manejan en colones (con algunos importados cotizados en dólares); conviene publicar la escala por unidad, paquete o caja y aclarar si incluyen el IVA del 13 %.",
      "SINPE Móvil y la transferencia SINPE dominan los cobros, junto al efectivo contra entrega en la ruta y el crédito a 15 o 30 días con clientes de confianza.",
      "Desde el Valle Central la mercancía sale a las provincias por reparto propio, encomiendas en bus, Correos de Costa Rica y couriers privados.",
      "Los negocios piden factura electrónica con su cédula física o jurídica: el catálogo ordena el pedido y tu sistema de facturación emite el comprobante.",
    ],
    intro: [
      "Las <strong>distribuidoras en Costa Rica</strong> mueven su mercancía desde el Valle Central hacia un país lleno de pulperías, minisúper y sodas que piden por WhatsApp cuando se les acaba el arroz, los refrescos o los desechables. Entre el fabricante o el importador y ese pequeño comercio están las comercializadoras y distribuidoras costarricenses que compran por volumen y venden por caja, por paquete o por docena, muchas veces con el mismo agente de ventas visitando la misma ruta cada semana.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Costa Rica, cómo cotizan en colones, cómo cobran con SINPE Móvil y dan crédito, cómo llegan a Guanacaste, la Zona Sur o el Caribe, qué pide la factura electrónica de Hacienda y qué cambia cuando la lista de precios deja de ser una foto reenviada y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista costarricense se concentra en el Valle Central: San José, Heredia, Alajuela y Cartago. El CENADA, en Barreal de Heredia, es el gran centro de abastecimiento de frutas, verduras y productos perecederos; el Mercado Borbón y los alrededores del Mercado Central en San José siguen siendo punto de compra para pulperos y sodas; y en zonas industriales como La Uruca, Pavas, Coyol de Alajuela o Cartago están las bodegas de distribuidoras de abarrotes, bebidas, limpieza, desechables, ferretería y cosméticos. Fuera del Valle Central, ciudades como Liberia, Ciudad Quesada, Pérez Zeledón, Puntarenas y Limón funcionan como polos regionales con sus propios distribuidores.",
      "Un día típico se parece en casi todos los rubros: agentes de ventas que visitan pulperías y minisúper por ruta con la lista en el teléfono, un WhatsApp del negocio que recibe pedidos de reposición desde temprano, alguien en la oficina que consolida, revisa existencias y arma la carga, y un camión que sale a repartir al día siguiente. Los clientes de las provincias costeras piden por chat, pagan por SINPE y reciben por encomienda o en la ruta semanal.",
      "Un detalle muy tico que afecta la logística: las direcciones se dan por referencias (\"200 metros al norte de la iglesia, casa esquinera\"). Cuando el pedido llega por audio o por mensajes sueltos, esas señas se pierden entre la conversación; cuando llega escrito desde un catálogo, el repartidor tiene la dirección completa en el mismo mensaje que el pedido.",
    ],
    buyers: [
      ["Pulperías y minisúper", "Pedidos semanales de muchas referencias en pocas unidades; compran por paquete o caja, pagan con SINPE Móvil o en efectivo y valoran el crédito corto."],
      ["Sodas, restaurantes y cafeterías", "Reposición frecuente de insumos, bebidas y desechables, muchas veces con entrega el mismo día o el siguiente."],
      ["Hoteles y negocios turísticos", "En Guanacaste, el Pacífico Central y el Caribe compran volumen en temporada alta y necesitan saber qué hay disponible antes de que salga el camión."],
      ["Revendedores por Facebook, Instagram y WhatsApp", "Compran por docena o por paquete y quieren fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista en foto o PDF que nadie actualiza:</strong> sube el costo del proveedor o se mueve el tipo de cambio, ajustas precios y la pulpería sigue pidiendo con la lista vieja.",
      "<strong>El pedido dictado por audio:</strong> el pulpero manda una nota de voz mientras atiende y alguien tiene que transcribirla sin confundir presentaciones ni sabores.",
      "<strong>Comprobantes de SINPE por cuadrar:</strong> capturas de pantalla que llegan por el chat y hay que revisar una por una contra el estado de cuenta antes de despachar.",
      "<strong>Las provincias sin agente:</strong> los clientes de la Zona Sur, Upala o Talamanca dependen de fotos sueltas y llamadas para armar su pedido.",
      "<strong>Stock que no cuadra:</strong> se confirma una caja que ya se vendió a otro cliente esa misma mañana, y el reclamo llega cuando el camión ya salió.",
    ],
    currencyNote:
      "En Costa Rica la lista de precios se maneja en colones (₡), aunque algunos productos importados se cotizan en dólares a nivel de proveedor y hay clientes, sobre todo en turismo, que preguntan en dólares. Para tu cliente lo más claro es un solo precio en colones por presentación, con la escala de mayoreo a la vista: por unidad, por paquete, por docena o por caja. Define si tus precios incluyen el IVA del 13 % y dilo en el catálogo, porque la pulpería que compra para revender y la empresa que pide factura a nombre de su cédula jurídica hacen cuentas distintas. Si le vendes a la vez a minisúper grandes y a pulperías pequeñas, separa los niveles con rangos de cantidad: el que compra diez cajas no debería pagar lo mismo que el que compra una.",
    payments: [
      ["SINPE Móvil", "El cobro estrella: pago inmediato al número de teléfono del negocio, usado tanto por pulperías como por clientes de las provincias."],
      ["Transferencia SINPE (cuenta IBAN)", "Para montos mayores y clientes formales; BAC Credomatic, Banco Nacional, Banco de Costa Rica y Banco Popular concentran la mayoría de cuentas comerciales."],
      ["Efectivo contra entrega", "El método de confianza en la ruta, en el primer pedido y con pulperías pequeñas."],
      ["Datáfono", "Presente en mostrador y con algunos repartidores que cobran con tarjeta al entregar."],
    ],
    credit:
      "El crédito de 15 a 30 días es habitual con pulperías y minisúper de confianza, y con hoteles, restaurantes y empresas formales puede estirarse más. El riesgo está en la cartera que vive en la libreta o en la memoria del agente de ventas: saber quién debe, cuánto y desde cuándo, y no volver a despachar a crédito a quien tiene saldos vencidos. Las distribuidoras que mejor cobran dan crédito solo después de varias compras de contado, fijan un límite por cliente y aprovechan la visita de ruta para cobrar lo pendiente, muchas veces por SINPE Móvil en el momento.",
    logistics:
      "En el Valle Central se reparte con camión o panel propio por rutas fijas (\"los martes, Heredia y Santo Domingo\"). Hacia las provincias, las distribuidoras costarricenses combinan encomiendas en las empresas de bus que salen de San José, Correos de Costa Rica y couriers privados para cajas y bultos, rutas semanales propias a Guanacaste, Puntarenas o Limón para pedidos grandes, y transportistas de confianza para la Zona Sur y la Zona Norte. Publicar tus días de despacho por provincia y un pedido mínimo para envío evita cotizar cada pedido a mano.",
    fiscal:
      "En Costa Rica los contribuyentes emiten comprobantes electrónicos según la normativa del Ministerio de Hacienda, que hoy se gestiona desde la plataforma TRIBU-CR. La versión 4.4 de la factura electrónica pide más detalle, como el medio de pago (incluido SINPE Móvil) y el código de actividad económica, y las empresas, hoteles y negocios formales casi siempre piden la factura a nombre de su cédula jurídica. Si estás en el régimen simplificado, las obligaciones cambian, así que confírmalo con tu contador. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: el flujo sano es recibir el pedido completo por el catálogo, con cédula y datos del cliente, confirmarlo y facturarlo en tu sistema de facturación electrónica.",
    tips: [
      "<strong>Cambia la foto de la lista por un enlace.</strong> El catálogo se actualiza en el mismo link: cuando sube el costo del proveedor, todas tus pulperías ven el precio nuevo sin que reenvíes nada.",
      "<strong>Separa el precio de pulpería y el de minisúper con rangos de cantidad.</strong> Quien compra por volumen ve su precio sin negociar por chat, y quien compra poco ve cuánto ahorra si completa la caja.",
      "<strong>Pide la cédula y las señas completas en el pedido.</strong> Así facturas sin volver a escribirle al cliente y el repartidor llega a la primera, aunque la dirección sea \"frente a la plaza\".",
      "<strong>Publica tus días de despacho por provincia.</strong> El cliente de Liberia o de Pérez Zeledón sabe cuándo sale su encomienda y arma su pedido para ese día.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Costa Rica a las pulperías?",
        a: "Con agentes de ventas que visitan las pulperías y minisúper por ruta y toman el pedido, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión propio en el Valle Central y por encomienda, courier o ruta semanal en las provincias. Un catálogo digital hace que el pedido de WhatsApp llegue escrito, con cantidades, total y la dirección completa.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Costa Rica?",
        a: "SINPE Móvil es el más usado, seguido de la transferencia SINPE para montos grandes, el efectivo contra entrega en la ruta y el datáfono en mostrador. Conviene publicar los métodos aceptados en el catálogo, pedir el comprobante y confirmar cada pago antes de despachar.",
      },
      {
        q: "¿Una distribuidora en Costa Rica tiene que emitir factura electrónica?",
        a: "En general sí: los contribuyentes emiten comprobantes electrónicos según la normativa del Ministerio de Hacienda, gestionada desde TRIBU-CR, y la versión 4.4 pide detalles como el medio de pago. Las obligaciones cambian si estás en el régimen simplificado, así que confírmalo con tu contador. Un catálogo digital no reemplaza la factura electrónica: ordena el pedido para que lo factures después.",
      },
    ],
  },
  // ───────────────────────────── Honduras ─────────────────────────────
  {
    name: "Honduras",
    slug: "honduras",
    demonymF: "hondureñas",
    metaWord: "distribuidoras",
    currency: "lempiras",
    date: "2026-12-15",
    coverImage: "/blog/cliente-compras.jpg",
    bodyImage: "/blog/catalogo-movil.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Honduras: pulperías y mercados, precios en lempiras, transferencias, Tigo Money, crédito, encomiendas y factura con CAI.",
    excerpt:
      "Pulperías, mercados de Comayagüela y San Pedro Sula, encomiendas a los departamentos: así venden al mayor las distribuidoras en Honduras y cómo ordenarlo.",
    keyPoints: [
      "Las distribuidoras en Honduras abastecen sobre todo a pulperías, mercaditos, minisúper, comedores y revendedores, y la reposición entre visitas del vendedor se pide por WhatsApp.",
      "Los precios se manejan en lempiras (L), por unidad, paquete, fardo o caja; conviene publicar la escala de mayoreo y aclarar si el precio incluye el ISV del 15 %.",
      "La transferencia bancaria y el efectivo contra entrega dominan los cobros, con Tigo Money, el pago con QR bancario y el datáfono cada vez más presentes.",
      "Desde Tegucigalpa y San Pedro Sula la mercancía sale a los departamentos por camión propio, encomiendas en buses interurbanos y couriers nacionales.",
      "Los negocios formales piden factura con su RTN y el CAI vigente del SAR: el catálogo ordena el pedido y tu sistema de facturación emite el documento fiscal.",
    ],
    intro: [
      "Las <strong>distribuidoras en Honduras</strong> trabajan entre dos polos: Tegucigalpa y Comayagüela por un lado, y San Pedro Sula, la capital industrial, por el otro. Desde ahí abastecen a miles de pulperías, mercaditos, comedores y minisúper que piden por WhatsApp cuando se les acaban el aceite, las bebidas, los desechables o los productos de limpieza. Entre el fabricante o el importador y ese pequeño comercio están las comercializadoras y distribuidoras hondureñas que compran por volumen y venden por fardo, por caja o por docena, casi siempre con un vendedor que recorre la misma ruta cada semana.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Honduras, cómo cotizan en lempiras, cómo cobran y dan crédito, cómo llegan a La Ceiba, Choluteca, Copán u Olancho, qué piden los documentos fiscales del SAR y qué cambia cuando la lista de precios deja de ser una foto reenviada y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista hondureño se reparte entre la capital y el valle de Sula. En Comayagüela, los mercados de la zona del Zonal Belén, San Isidro y Las Américas concentran a mayoristas de abarrotes, granos, plásticos y ropa que abastecen a pulperos de todo el centro del país. En San Pedro Sula, los alrededores del Mercado Medina-Concepción, el Dandy y el Guamilito, junto con las bodegas de los bulevares y de Choloma y Villanueva, son el punto de compra del norte. Fuera de esos dos polos, ciudades como La Ceiba, Choluteca, Comayagua, Santa Rosa de Copán, Juticalpa, Danlí y El Progreso funcionan como centros regionales con sus propios distribuidores.",
      "Un día típico se repite en casi todos los rubros: vendedores que visitan pulperías y mercaditos por ruta con la lista en el teléfono, un WhatsApp del negocio que recibe pedidos de reposición desde temprano, alguien en la bodega que consolida, revisa existencias y arma la carga, y un camión que sale a repartir. Los clientes de los departamentos más lejanos piden por chat, pagan por transferencia y reciben por encomienda en el bus o en la ruta de la semana.",
      "Un detalle muy hondureño que afecta la logística: las direcciones se dan por referencias (\"de la pulpería La Bendición, una cuadra arriba, portón verde\"). Cuando el pedido llega por audio o en mensajes sueltos, esas señas se pierden en la conversación; cuando llega escrito desde un catálogo, el repartidor tiene la dirección completa en el mismo mensaje que el pedido.",
    ],
    buyers: [
      ["Pulperías y mercaditos", "Pedidos semanales de muchas referencias en pocas unidades; compran por paquete o fardo, pagan en efectivo o por transferencia y valoran el crédito corto."],
      ["Comedores, baleaderas y restaurantes", "Reposición frecuente de granos, aceite, bebidas y desechables, muchas veces con entrega el mismo día o el siguiente."],
      ["Minisúper y supermercados independientes", "Pedidos más grandes, piden factura con su RTN y suelen negociar crédito a 15 o 30 días."],
      ["Revendedores por Facebook, Instagram y WhatsApp", "Compran por docena o por paquete y quieren fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista en foto o PDF que nadie actualiza:</strong> sube el costo del proveedor, ajustas precios y la pulpería sigue pidiendo con la lista de hace tres semanas.",
      "<strong>El pedido dictado por audio:</strong> el pulpero manda una nota de voz mientras atiende y alguien tiene que transcribirla sin confundir presentaciones, marcas ni sabores.",
      "<strong>Comprobantes de transferencia por cuadrar:</strong> capturas de pantalla de distintos bancos que llegan por el chat y hay que verificar una por una antes de despachar.",
      "<strong>Los departamentos sin vendedor:</strong> los clientes de Olancho, Gracias a Dios o las Islas de la Bahía dependen de fotos sueltas y llamadas para armar su pedido.",
      "<strong>Stock que no cuadra:</strong> se confirma un fardo que ya se vendió a otro cliente esa misma mañana, y el reclamo llega cuando el camión ya salió.",
    ],
    currencyNote:
      "En Honduras la lista de precios se maneja en lempiras (L), aunque algunos importadores cotizan en dólares a nivel de proveedor. Para tu cliente lo más claro es un solo precio en lempiras por presentación, con la escala de mayoreo a la vista: por unidad, por paquete, por fardo o por caja. Define si tus precios incluyen el ISV del 15 % y dilo en el catálogo, porque la pulpería que compra para revender y la empresa que pide factura con su RTN hacen cuentas distintas. Si le vendes a la vez a minisúper y a pulperías pequeñas, separa los niveles con rangos de cantidad: el que compra diez fardos no debería pagar lo mismo que el que compra uno.",
    payments: [
      ["Transferencia bancaria", "El cobro más común en pedidos por WhatsApp; BAC Credomatic, Banco Atlántida, Ficohsa, Banpaís y Banco de Occidente concentran la mayoría de cuentas comerciales."],
      ["Efectivo contra entrega", "El método de confianza en la ruta, en el primer pedido y con pulperías pequeñas."],
      ["Tigo Money y QR bancario", "Billetera móvil y pagos con código QR que crecen en mercados y pulperías para montos pequeños y medianos."],
      ["Datáfono", "Presente en mostrador y con algunos repartidores que cobran con tarjeta al entregar."],
    ],
    credit:
      "El crédito de 8 a 30 días es habitual con pulperías y minisúper de confianza, y con supermercados, hoteles y empresas formales puede estirarse más. El riesgo está en la cartera que vive en la libreta o en la memoria del vendedor: saber quién debe, cuánto y desde cuándo, y no volver a despachar a crédito a quien tiene saldos vencidos. Las distribuidoras que mejor cobran dan crédito solo después de varias compras de contado, fijan un límite por cliente y aprovechan la visita de ruta para cobrar lo pendiente, en efectivo o con una transferencia en el momento.",
    logistics:
      "En Tegucigalpa, Comayagüela y el valle de Sula se reparte con camión o pick-up propio por rutas fijas (\"los miércoles, Choloma y Villanueva\"). Hacia los departamentos, las distribuidoras hondureñas combinan encomiendas en las empresas de buses interurbanos, couriers nacionales para cajas y bultos, rutas semanales propias hacia la costa norte, el sur o el occidente para pedidos grandes, y transportistas de confianza para Olancho y La Mosquitia. Las Islas de la Bahía se abastecen por ferry o carga marítima desde La Ceiba. Publicar tus días de despacho por departamento y un pedido mínimo para envío evita cotizar cada pedido a mano.",
    fiscal:
      "En Honduras la facturación se rige por el Régimen de Facturación del Servicio de Administración de Rentas (SAR): los documentos fiscales llevan el RTN del emisor y un CAI (Código de Autorización de Impresión) vigente con su rango autorizado, y las empresas, supermercados y negocios formales casi siempre piden la factura con su propio RTN. El SAR viene incorporando la factura electrónica de forma gradual, así que confirma con tu contador qué modalidad te corresponde. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: el flujo sano es recibir el pedido completo por el catálogo, con RTN y datos del cliente, confirmarlo y facturarlo en tu sistema o talonario autorizado.",
    tips: [
      "<strong>Cambia la foto de la lista por un enlace.</strong> El catálogo se actualiza en el mismo link: cuando sube el costo del proveedor, todas tus pulperías ven el precio nuevo sin que reenvíes nada.",
      "<strong>Separa el precio de pulpería y el de minisúper con rangos de cantidad.</strong> Quien compra por fardo o caja ve su precio sin negociar por chat, y quien compra poco ve cuánto ahorra si completa el fardo.",
      "<strong>Pide el RTN y las señas completas en el pedido.</strong> Así facturas sin volver a escribirle al cliente y el repartidor llega a la primera, aunque la dirección sea \"frente a la cancha\".",
      "<strong>Publica tus días de despacho por departamento.</strong> El cliente de Juticalpa o de Santa Rosa de Copán sabe cuándo sale su encomienda y arma su pedido para ese día.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Honduras a las pulperías?",
        a: "Con vendedores que visitan las pulperías y mercaditos por ruta y toman el pedido, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión propio en Tegucigalpa y San Pedro Sula, y por encomienda, courier o ruta semanal en los departamentos. Un catálogo digital hace que el pedido de WhatsApp llegue escrito, con cantidades, total y la dirección completa.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Honduras?",
        a: "La transferencia bancaria y el efectivo contra entrega son los más usados, seguidos de Tigo Money, el pago con QR bancario y el datáfono en mostrador. Conviene publicar los métodos aceptados en el catálogo, pedir el comprobante y verificar cada pago en la banca en línea antes de despachar.",
      },
      {
        q: "¿Qué necesita la factura de una distribuidora en Honduras?",
        a: "Los documentos fiscales se emiten según el Régimen de Facturación del SAR: llevan el RTN del emisor, un CAI vigente con su rango autorizado y, cuando el cliente lo pide, su RTN. El SAR avanza de forma gradual hacia la factura electrónica, así que confirma con tu contador qué modalidad te aplica. Un catálogo digital no reemplaza la factura: ordena el pedido para que lo factures después.",
      },
    ],
  },
  // ───────────────────────────── Bolivia ─────────────────────────────
  {
    name: "Bolivia",
    slug: "bolivia",
    demonymF: "bolivianas",
    metaWord: "distribuidoras",
    currency: "bolivianos",
    date: "2026-12-18",
    coverImage: "/blog/etiquetas-oferta.jpg",
    bodyImage: "/blog/catalogo-laptop.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Bolivia: tiendas de barrio y mercados, precios en bolivianos, cobro con QR, crédito, encomiendas y factura del SIN.",
    excerpt:
      "La Cancha, Los Pozos, la 16 de Julio y encomiendas por flota: así venden al mayor las distribuidoras en Bolivia y cómo ordenar sus pedidos por WhatsApp.",
    keyPoints: [
      "Las distribuidoras en Bolivia abastecen sobre todo a tiendas de barrio, puestos de mercado, minimercados, pensiones y revendedores, y la reposición entre visitas del vendedor se pide por WhatsApp.",
      "Los precios se manejan en bolivianos (Bs) por unidad, paquete, caja, arroba o quintal; con un tipo de cambio que se movió mucho, conviene actualizar la lista en lote y no por foto.",
      "El cobro con QR interbancario se volvió el método estrella junto al efectivo y la transferencia: el catálogo debe decir claramente que aceptas QR.",
      "Desde el eje La Paz–El Alto, Cochabamba y Santa Cruz la mercancía viaja a los demás departamentos como encomienda en flotas, en camión propio o con transportistas de carga.",
      "Los negocios formales piden factura con su NIT emitida en el sistema de facturación del SIN: el catálogo ordena el pedido y tu sistema emite el documento fiscal.",
    ],
    intro: [
      "Las <strong>distribuidoras en Bolivia</strong> mueven la mercancía a lo largo del eje troncal: La Paz y El Alto en el altiplano, Cochabamba en el centro y Santa Cruz en el oriente, que concentra buena parte del comercio mayorista del país. Desde esas tres ciudades abastecen a miles de tiendas de barrio, puestos de mercado, minimercados y pensiones que piden por WhatsApp cuando se les acaban el aceite, el arroz, las bebidas, los desechables o los productos de limpieza. Entre el fabricante o el importador y ese pequeño comercio están las comercializadoras y distribuidoras bolivianas que compran por volumen y venden por caja, por paquete, por arroba o por quintal.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en Bolivia, cómo cotizan en bolivianos en un contexto de tipo de cambio cambiante, cómo cobran con QR y dan crédito, cómo llegan a Sucre, Tarija, Potosí, Oruro, Trinidad o Cobija, qué pide la facturación del SIN y qué cambia cuando la lista de precios deja de ser una foto reenviada y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista boliviano tiene puntos de referencia en cada ciudad del eje. En La Paz, la zona del Gran Poder, la Max Paredes, la Eloy Salmón y la Huyustus concentran a mayoristas de abarrotes, ropa, plásticos y electrónica, mientras que en El Alto la feria 16 de Julio reúne cada jueves y domingo a miles de comerciantes que compran para revender. En Cochabamba, La Cancha es uno de los mercados al aire libre más grandes de Sudamérica y punto de compra para los valles. En Santa Cruz, Los Pozos, La Ramada, el Mercado Mutualista y el Abasto, junto con las bodegas sobre los anillos, abastecen al oriente y a buena parte del país. Fuera del eje, Sucre, Tarija, Potosí, Oruro, Trinidad y Riberalta tienen sus propios distribuidores regionales.",
      "Un día típico se parece en casi todos los rubros: vendedores que visitan tiendas y puestos por ruta con la lista en el teléfono, un WhatsApp del negocio que recibe pedidos de reposición desde temprano, alguien en el depósito que consolida, revisa existencias y arma la carga, y un camión que sale a repartir. Los clientes de otros departamentos piden por chat, pagan con QR o transferencia y reciben su pedido como encomienda en la flota del día o en la ruta de la semana.",
      "Un detalle muy boliviano que afecta la venta: muchos productos se piden en unidades de mercado como la arroba o el quintal, y conviven con la caja, el paquete y la docena. Cuando el pedido llega por audio (\"mándame dos quintales del de siempre y una caja de la otra marca\"), alguien tiene que adivinar qué es \"el de siempre\"; cuando llega escrito desde un catálogo, cada línea dice producto, presentación y cantidad.",
    ],
    buyers: [
      ["Tiendas de barrio y puestos de mercado", "Pedidos semanales de muchas referencias en pocas unidades; compran por paquete, caja o arroba, pagan en efectivo o con QR y valoran el crédito corto."],
      ["Pensiones, comideras y restaurantes", "Reposición frecuente de arroz, aceite, azúcar, bebidas y desechables, muchas veces con entrega el mismo día o el siguiente."],
      ["Minimercados y supermercados independientes", "Pedidos más grandes, piden factura con su NIT y suelen negociar crédito a 15 o 30 días."],
      ["Revendedores por TikTok, Facebook y WhatsApp", "Compran por docena o por paquete y quieren fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista que se desactualiza con cada salto del dólar:</strong> el proveedor sube el costo, ajustas precios y la tienda sigue pidiendo con la foto de la lista de hace dos semanas.",
      "<strong>El pedido dictado por audio:</strong> el cliente manda una nota de voz mientras atiende y alguien tiene que transcribirla sin confundir marcas, presentaciones ni unidades.",
      "<strong>Comprobantes de QR y transferencias por cuadrar:</strong> capturas de distintos bancos que llegan por el chat y hay que verificar una por una antes de despachar.",
      "<strong>Los departamentos sin vendedor:</strong> los clientes de Beni, Pando o el sur dependen de fotos sueltas y llamadas para armar su pedido.",
      "<strong>Stock que no cuadra:</strong> se confirma una caja que ya se vendió a otro cliente esa misma mañana, y el reclamo llega cuando la encomienda ya salió.",
    ],
    currencyNote:
      "En Bolivia la lista de precios se maneja en bolivianos (Bs). Después de años de escasez de dólares y de una brecha entre el tipo de cambio oficial y el paralelo, el país pasó a un régimen cambiario más flexible, y los costos de lo importado se movieron varias veces. Para tu cliente lo más claro es un solo precio en bolivianos por presentación, con la escala de mayoreo a la vista: por unidad, por paquete, por caja o por quintal. Cuando cambie tu costo, ajusta los precios en lote por categoría en lugar de rehacer la lista: el mismo enlace queda al día para todos. Y aclara en el catálogo si tus precios incluyen la factura, porque la tienda que compra para revender y la empresa que pide factura con su NIT hacen cuentas distintas.",
    payments: [
      ["Pago con QR", "El QR interbancario permite cobrar al instante desde cualquier banco; es el método que más creció en mercados, tiendas y pedidos por WhatsApp."],
      ["Transferencia bancaria", "Habitual en pedidos grandes y con clientes de otros departamentos; Banco Unión, BNB, Banco Mercantil Santa Cruz, BCP, Banco Ganadero y BancoSol concentran muchas cuentas comerciales."],
      ["Efectivo contra entrega", "El método de confianza en la ruta, en el primer pedido y con tiendas pequeñas."],
      ["Billeteras móviles", "Tigo Money y las billeteras de los bancos se usan para montos pequeños y para clientes sin cuenta bancaria."],
    ],
    credit:
      "El crédito de 7 a 30 días es habitual con tiendas y minimercados de confianza, y con supermercados, hoteles y empresas formales puede estirarse más. El riesgo está en la cartera que vive en el cuaderno o en la memoria del vendedor: saber quién debe, cuánto y desde cuándo, y no volver a despachar a crédito a quien tiene saldos vencidos. Con precios que cambian, además, conviene dejar claro que el crédito se cobra al precio del día del pedido. Las distribuidoras que mejor cobran dan crédito solo después de varias compras al contado, fijan un límite por cliente y aprovechan la visita de ruta para cobrar lo pendiente con QR en el momento.",
    logistics:
      "Dentro de La Paz y El Alto, Cochabamba y Santa Cruz se reparte con camión o furgoneta propia por rutas fijas (\"los martes, Plan 3000 y la Villa Primero de Mayo\"). Hacia los demás departamentos, las distribuidoras bolivianas combinan encomiendas en las flotas interdepartamentales que salen de las terminales de buses, transportistas de carga para pedidos grandes y rutas propias hacia los valles o el sur. Para Beni y Pando, la carga por carretera tarda más en época de lluvias y algunos envíos van por vía aérea. Publicar tus días de despacho por departamento y un pedido mínimo para envío evita cotizar cada pedido a mano.",
    fiscal:
      "En Bolivia la facturación la regula el Servicio de Impuestos Nacionales (SIN): los contribuyentes del régimen general emiten sus facturas con NIT a través de las modalidades del Sistema de Facturación (en línea, electrónica o computarizada) que el SIN asigna, y el precio facturado incluye el IVA del 13 %. Las empresas, supermercados y negocios formales casi siempre piden factura con su NIT, mientras que muchos comerciantes pequeños están en regímenes especiales con otras reglas. Confirma con tu contador qué te corresponde. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: el flujo sano es recibir el pedido completo por el catálogo, con NIT o CI y razón social del cliente, confirmarlo y facturarlo en tu sistema.",
    tips: [
      "<strong>Cambia la foto de la lista por un enlace.</strong> Cuando sube el costo del proveedor, ajustas en lote por categoría y todas tus tiendas ven el precio nuevo sin que reenvíes nada.",
      "<strong>Publica las presentaciones tal como compra tu cliente.</strong> Si vendes por arroba, quintal, caja o paquete, crea cada presentación como variante con su precio. En los productos de una sola presentación, usa la escala por cantidad para el cliente que compra volumen.",
      "<strong>Di en grande que aceptas QR.</strong> Pon tu QR y tus cuentas en los métodos de pago del catálogo, pide el comprobante en el pedido y verifica antes de despachar.",
      "<strong>Publica tus días de despacho por departamento.</strong> El cliente de Tarija, Sucre o Trinidad sabe cuándo sale su encomienda y arma su pedido para ese día.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Bolivia a las tiendas de barrio?",
        a: "Con vendedores que visitan tiendas y puestos de mercado por ruta y toman el pedido, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión propio dentro de La Paz, El Alto, Cochabamba y Santa Cruz, y por encomienda en flota o transportista hacia los demás departamentos. Un catálogo digital hace que el pedido de WhatsApp llegue escrito, con cantidades, total y la dirección completa.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Bolivia?",
        a: "El pago con QR interbancario, la transferencia y el efectivo contra entrega son los más usados, seguidos de billeteras móviles como Tigo Money. Conviene publicar el QR y las cuentas en el catálogo, pedir el comprobante y verificar cada pago en la banca en línea antes de despachar.",
      },
      {
        q: "¿Cómo manejo los precios de mi distribuidora si cambia el tipo de cambio en Bolivia?",
        a: "Publica un solo precio en bolivianos por presentación y actualízalo en lote cuando cambie tu costo, en vez de rehacer y reenviar la lista. Con un catálogo digital el enlace es siempre el mismo, así que todos tus clientes ven el precio vigente. Si das crédito, deja claro que se cobra al precio del día del pedido.",
      },
    ],
  },
  // ───────────────────────────── El Salvador ─────────────────────────────
  {
    name: "El Salvador",
    slug: "el-salvador",
    demonymF: "salvadoreñas",
    metaWord: "distribuidoras",
    currency: "dólares",
    date: "2026-12-23",
    coverImage: "/blog/equipo-trabajando.jpg",
    bodyImage: "/blog/cliente-compras.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en El Salvador: tiendas de colonia, pupuserías, precios en dólares, cobro con Transfer365, crédito, rutas y factura DTE.",
    excerpt:
      "Tiendas de colonia, pupuserías, rutas semanales y cobro con Transfer365: así venden al mayor las distribuidoras en El Salvador y cómo ordenar sus pedidos.",
    keyPoints: [
      "Las distribuidoras en El Salvador abastecen sobre todo a tiendas de colonia, puestos de mercado, pupuserías, comedores y minisúper, y la reposición entre visitas del vendedor se pide por WhatsApp.",
      "Los precios van en dólares y sin conversiones, pero el margen se juega en centavos: conviene publicar la escala por fardo, caja o quintal y aclarar si incluye el IVA del 13 %.",
      "Transfer365 permite cobrar al instante entre bancos distintos, a cualquier hora, y convive con el efectivo contra entrega, que sigue mandando en la tienda pequeña.",
      "El país es compacto: con una bodega en el área metropolitana y rutas fijas a occidente y oriente se puede atender a los 14 departamentos.",
      "El cliente que es contribuyente pide Comprobante de Crédito Fiscal con su NIT y NRC: el catálogo ordena el pedido y tu sistema de facturación emite el DTE.",
    ],
    intro: [
      "Las <strong>distribuidoras en El Salvador</strong> tienen una ventaja que pocos mercados de la región ofrecen: un país compacto, con una sola moneda de uso diario, el dólar, y con decenas de miles de tiendas de colonia repartidas por todos los municipios. Esas tiendas trabajan con poco inventario y poca caja, así que compran seguido y en cantidades pequeñas: hoy un fardo de agua, mañana media caja de aceite, el viernes los churros y las gaseosas del fin de semana. Entre el fabricante o el importador y ese mostrador están las comercializadoras y distribuidoras salvadoreñas que compran por volumen y venden por fardo, por caja, por docena o por quintal.",
      "En esta guía vemos a quién le venden las distribuidoras y comercializadoras en El Salvador, cómo arman sus precios en dólares, cómo cobran con Transfer365 y dan crédito, cómo organizan las rutas a Santa Ana, Sonsonate, San Miguel o Usulután, qué piden los documentos electrónicos de Hacienda y qué cambia cuando la lista de precios deja de ser una foto reenviada y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista salvadoreño se concentra en el área metropolitana de San Salvador. El Mercado Central y sus alrededores son punto de compra para comerciantes de todo el país, y La Tiendona es la referencia en frutas, verduras y granos al por mayor. Las bodegas de distribuidoras e importadores se reparten entre San Salvador, Soyapango, Ilopango y Antiguo Cuscatlán, cerca de las carreteras por donde sale la carga. Fuera de la capital hay dos polos claros: Santa Ana, que abastece al occidente junto con Sonsonate y Ahuachapán, y San Miguel, que hace lo mismo con el oriente, hacia Usulután, Morazán y La Unión.",
      "Un día típico se repite en casi todos los rubros: vendedores que visitan tiendas y puestos por ruta, casi siempre una vez por semana, con la lista en el teléfono; un WhatsApp del negocio que recibe pedidos de reposición desde temprano; alguien en la bodega que consolida, revisa existencias y arma la carga; y un camión o un pick-up que sale a repartir. Entre una visita y otra, el tendero que se quedó sin producto le escribe al primero que le contesta.",
      "Ahí está el detalle que decide muchas ventas: muchas tiendas de colonia las atiende una sola persona, que hace su pedido entre un cliente y otro. Por eso manda audios cortos (\"mándeme lo de siempre y dos fardos de la grande\") y no tiene tiempo de responder cinco preguntas. Un catálogo que ya muestra presentaciones, precios y existencias le permite armar el pedido en un par de minutos, a la hora que cierre la tienda.",
    ],
    buyers: [
      ["Tiendas de colonia y puestos de mercado", "Pedidos semanales de muchas referencias en pocas unidades; compran por fardo, caja o docena, pagan con lo que vendieron en el día y valoran el crédito corto."],
      ["Pupuserías, comedores y restaurantes", "Reposición frecuente de harina, frijol, queso, aceite, bebidas y desechables, muchas veces con entrega el mismo día o el siguiente."],
      ["Minisúper, farmacias y supermercados independientes", "Pedidos más grandes; piden Comprobante de Crédito Fiscal y suelen negociar crédito a 15 o 30 días."],
      ["Revendedores por Facebook, Instagram, TikTok y WhatsApp", "Compran por docena o por paquete y quieren fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista en foto que nadie actualiza:</strong> el proveedor sube unos centavos por unidad, ajustas precios y la tienda sigue pidiendo con la imagen de hace tres semanas. En productos de margen corto, esa diferencia se come la ganancia del fardo.",
      "<strong>El pedido dictado por audio:</strong> \"lo de siempre\" obliga a buscar en el chat qué pidió la semana pasada, y a adivinar marca, tamaño y sabor.",
      "<strong>Comprobantes por cuadrar:</strong> capturas de transferencias de distintos bancos que llegan por el chat y hay que verificar en la cuenta antes de despachar.",
      "<strong>El cliente que queda fuera de la ruta:</strong> tiendas de Chalatenango, Cabañas o Morazán que el vendedor visita poco y que dependen de fotos sueltas para pedir.",
      "<strong>Datos fiscales a medias:</strong> el pedido ya salió y todavía falta el NRC o el correo del cliente para emitirle su comprobante.",
    ],
    currencyNote:
      "En El Salvador todo se cotiza y se cobra en dólares, así que no hay tasa de cambio que explicar. Bitcoin dejó de ser de aceptación obligatoria para los comercios con la reforma de 2025: recibirlo es decisión de cada negocio. La dificultad está en otra parte, en los centavos. Cuando un producto se revende en una cora o en cincuenta centavos, el tendero calcula al detalle cuánto le queda por unidad y cambia de proveedor por muy poco. Por eso conviene publicar el precio por presentación (unidad, docena, fardo, caja, quintal) y la escala por cantidad, para que vea de inmediato cuánto baja su costo si completa el fardo. Aclara también si tus precios incluyen el IVA del 13 %: la tienda que no es contribuyente mira el precio final, mientras que el minisúper que pide crédito fiscal compara el precio sin IVA.",
    payments: [
      ["Transfer365", "El sistema de transferencias inmediatas del Banco Central de Reserva: mueve dinero entre bancos distintos las 24 horas, y con Transfer365 Móvil se envía con el número de teléfono. Es el cobro natural para un pedido por WhatsApp."],
      ["Transferencia en el mismo banco", "Muy usada con clientes fijos; por eso muchas distribuidoras publican cuentas en más de un banco, como Banco Agrícola, Cuscatlán, BAC o Davivienda."],
      ["Efectivo contra entrega", "El método de confianza en la ruta, en el primer pedido y con la tienda que paga con la venta del día."],
      ["Tarjeta y enlace de pago", "Útil en mostrador y con restaurantes o empresas; considera la comisión del banco antes de fijar tu precio de mayoreo."],
    ],
    credit:
      "El crédito de una semana, de visita a visita, es el más común con la tienda de colonia: el vendedor entrega hoy y cobra cuando vuelve. Con minisúper, restaurantes y empresas formales se estira a 15 o 30 días. Como la mayoría de las tiendas tiene poco acceso a financiamiento bancario, el crédito del proveedor pesa mucho en la decisión de compra, y también es donde más dinero se pierde si la cartera vive en un cuaderno. Las distribuidoras que mejor cobran dan crédito solo después de varias compras de contado, fijan un límite por cliente, no entregan un pedido nuevo si el anterior sigue pendiente y cobran por Transfer365 en el momento de la visita.",
    logistics:
      "La distancia juega a favor: desde San Salvador se llega por carretera a casi cualquier cabecera departamental en la misma jornada. Lo habitual es repartir con camión o pick-up propio por zonas fijas (\"los martes, Soyapango e Ilopango; los jueves, Santa Ana y Sonsonate\") y dejar un día a la semana para el oriente. Para pedidos pequeños fuera de ruta se usan couriers nacionales, varios con cobro contra entrega, y en la ciudad, mensajería en moto o un punto de encuentro acordado con el revendedor. Como el flete de un pedido chico puede costar más que su margen, publica un monto mínimo para entrega gratis y tus días de despacho por departamento. Pide además un punto de referencia y la ubicación por WhatsApp, porque en muchas colonias y cantones la dirección escrita no alcanza para llegar.",
    fiscal:
      "En El Salvador el Ministerio de Hacienda está llevando la facturación a los Documentos Tributarios Electrónicos (DTE), que son válidos cuando reciben el sello de recepción de Hacienda. A cada contribuyente se le asigna una fecha de incorporación, que se consulta con el NIT en el portal de facturación electrónica. Para una distribuidora la diferencia clave está en dos documentos: la <strong>Factura</strong>, para el consumidor final o la tienda que no está inscrita en IVA, y el <strong>Comprobante de Crédito Fiscal</strong>, para el cliente contribuyente, que necesita el IVA del 13 % separado y te dará su NIT y su NRC. Confirma con tu contador qué te corresponde y desde cuándo. El catálogo digital ordena pedidos y cobros, pero <strong>no emite el DTE</strong>: el flujo sano es recibir el pedido completo por el catálogo, pedir los datos fiscales al confirmarlo y emitir el documento en tu sistema de facturación.",
    tips: [
      "<strong>Muestra el ahorro por fardo en centavos.</strong> Publica el precio por unidad y el precio al completar fardo o caja. El tendero que ve cuánto le baja el costo por unidad redondea su pedido sin que el vendedor insista.",
      "<strong>Manda el enlace un día antes de la ruta.</strong> Un mensaje corto (\"mañana pasamos por su colonia, aquí puede armar su pedido\") hace que el camión salga con pedidos ya confirmados y no a ver quién compra.",
      "<strong>Pregunta desde el inicio si el cliente quiere crédito fiscal.</strong> Guarda su NIT, NRC, razón social y correo desde el primer pedido y no tendrás que perseguirlo cuando la mercancía ya salió.",
      "<strong>Publica tus cuentas y pide el comprobante de Transfer365.</strong> Verifica siempre que el dinero esté en tu cuenta antes de despachar: la captura es un aviso, no la confirmación.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en El Salvador a las tiendas de colonia?",
        a: "Con vendedores que visitan las tiendas por ruta, por lo general una vez por semana, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión o pick-up propio por zonas fijas, y con courier para pedidos pequeños fuera de ruta. Un catálogo digital hace que el pedido de WhatsApp llegue escrito, con presentaciones, cantidades, total y datos de entrega.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en El Salvador?",
        a: "Los más prácticos son la transferencia inmediata por Transfer365, que funciona entre bancos distintos las 24 horas, y el efectivo contra entrega. También se usan la transferencia dentro del mismo banco y la tarjeta en mostrador. Aceptar bitcoin es voluntario para los comercios desde la reforma de 2025. Conviene publicar los métodos en el catálogo y verificar cada pago en la cuenta antes de despachar.",
      },
      {
        q: "¿Qué documento fiscal entrega una distribuidora en El Salvador?",
        a: "Al consumidor final o a la tienda no inscrita en IVA se le entrega Factura; al cliente contribuyente, Comprobante de Crédito Fiscal con su NIT y NRC. Hacienda está incorporando a los contribuyentes a los Documentos Tributarios Electrónicos (DTE) según una fecha asignada a cada uno, que se consulta con el NIT. Un catálogo digital no emite estos documentos: ordena el pedido para que lo factures en tu sistema.",
      },
    ],
  },
  // ───────────────────────────── Paraguay ─────────────────────────────
  {
    name: "Paraguay",
    slug: "paraguay",
    demonymF: "paraguayas",
    metaWord: "distribuidoras",
    currency: "guaraníes",
    date: "2026-12-26",
    coverImage: "/blog/tienda-abierta.jpg",
    bodyImage: "/blog/vendedor-mostrador.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Paraguay: despensas de barrio, precios en guaraníes, transferencias con alias, QR, crédito, rutas y factura electrónica.",
    excerpt:
      "Despensas, autoservicios, rutas al interior y cobro con alias o QR: así venden al mayor las distribuidoras en Paraguay y cómo ordenar sus pedidos.",
    keyPoints: [
      "Las distribuidoras en Paraguay venden sobre todo a despensas, almacenes y autoservicios de barrio: el Ministerio de Industria y Comercio calcula unos 55.000 en todo el país.",
      "Los precios van en guaraníes, sin decimales y con muchos ceros: conviene escribirlos con punto de miles y separar el precio por unidad del precio por caja o fardo.",
      "La transferencia instantánea funciona las 24 horas, acepta un alias en lugar del número de cuenta y permite hasta ₲ 10.000.000 por operación.",
      "El interior se atiende con rutas fijas por zona y con transportadoras o encomiendas para los pedidos chicos: publicar días y mínimo de compra evita viajes a pérdida.",
      "La factura electrónica se amplía por grupos hasta septiembre de 2027: el catálogo ordena el pedido y tu sistema de facturación emite el documento.",
    ],
    intro: [
      "Las <strong>distribuidoras en Paraguay</strong> trabajan para un comercio que está en casi todas las cuadras: la despensa. Según el Ministerio de Industria y Comercio, en el país operan alrededor de 55.000 despensas y almacenes, y por ellos pasa la mayor parte del consumo masivo de los hogares. Son negocios familiares, con poco depósito y poca caja, que compran seguido y de a poco: unos fardos de gaseosa, una bolsa de azúcar, media caja de aceite. Entre el fabricante o el importador y ese mostrador están las comercializadoras y distribuidoras paraguayas que compran por volumen y venden por caja, por fardo, por docena o por bolsa.",
      "En esta guía vemos a quién le venden, cómo arman sus precios en guaraníes, cómo cobran con transferencia por alias o QR y dan crédito, cómo organizan el reparto desde Gran Asunción hacia Coronel Oviedo, Ciudad del Este o Encarnación, qué pasa con la factura electrónica y qué cambia cuando la lista de precios deja de ser un PDF reenviado y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El comercio mayorista paraguayo tiene su centro en Asunción y su área metropolitana. El Mercado de Abasto es la referencia en frutas, verduras y hortalizas, el Mercado 4 reúne a comerciantes de casi cualquier rubro, y muchos depósitos de distribuidoras e importadoras están en ciudades vecinas como San Lorenzo, Fernando de la Mora, Luque o Mariano Roque Alonso. Fuera de la capital hay dos polos claros: Ciudad del Este, que abastece al Alto Paraná y sus alrededores, y Encarnación, que hace lo mismo con Itapúa y el sur. Coronel Oviedo y Caaguazú, sobre la ruta que une Asunción con Ciudad del Este, son paradas naturales del reparto.",
      "La jornada se parece en casi todos los rubros. Un vendedor recorre su zona con la lista en el teléfono y visita cada despensa en un día fijo; el WhatsApp del negocio recibe reposiciones desde temprano; en el depósito alguien junta los pedidos, revisa existencias y arma la carga; y el camión o la camioneta sale a repartir al día siguiente. Entre visita y visita, la despensa que se quedó sin producto le escribe al proveedor que contesta primero.",
      "Esa rapidez compite además con los supermercados mayoristas, donde el despensero puede ir a buscar la mercadería por su cuenta y ver todos los precios en la góndola. La ventaja de la distribuidora es llevar el pedido hasta la puerta y dar crédito, pero solo pesa si el cliente también puede ver precios y disponibilidad sin tener que preguntar. Ahí es donde un catálogo hace la diferencia: la despensa arma su pedido en unos minutos, cuando baja el movimiento o después de cerrar.",
    ],
    buyers: [
      ["Despensas y almacenes de barrio", "Pedidos semanales de muchas referencias en pocas unidades; compran por fardo, caja o docena y valoran la entrega en la puerta y el crédito corto."],
      ["Autoservicios, farmacias y minimercados", "Pedidos más grandes y planificados; piden factura con RUC y suelen negociar plazo."],
      ["Copetines, lomiterías y restaurantes", "Reposición frecuente de bebidas, aceite, harina, carnes y desechables, con entrega rápida y a primera hora."],
      ["Revendedores por WhatsApp, Instagram, Facebook y TikTok", "Compran por docena o surtido y necesitan fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>El cero de más o de menos:</strong> entre ₲ 15.000 y ₲ 150.000 hay una sola tecla. En una lista escrita a mano o dictada por audio, ese error se descubre recién al cobrar.",
      "<strong>\"¿Ese precio es por unidad o por caja?\":</strong> la pregunta que más se repite cuando la lista no separa las presentaciones.",
      "<strong>El precio que cambió con el dólar:</strong> si vendes productos importados, tu costo se mueve y la despensa sigue pidiendo con el PDF del mes pasado.",
      "<strong>Transferencias por identificar:</strong> comprobantes que llegan por el chat a nombre de un familiar del cliente y que hay que cruzar con la cuenta antes de cargar el camión.",
      "<strong>El interior que pide a ciegas:</strong> clientes de San Pedro, Concepción o Misiones que el vendedor visita poco y que dependen de fotos sueltas para saber qué hay.",
    ],
    currencyNote:
      "En Paraguay se cotiza y se cobra en guaraníes, una moneda sin centavos en la práctica y con cifras largas. Por eso la claridad vale más que cualquier diseño: escribe siempre el punto de miles (₲ 85.000, no 85000 ni \"85 mil\"), usa precios redondos y publica por separado la unidad, la docena, el fardo y la caja. Si importas o compras en dólares, define cada cuánto revisas tu lista y ajusta por categoría, en lugar de corregir producto por producto; en zonas de frontera, donde también circulan reales y dólares, aclara qué moneda recibes y a qué cotización. Ten en cuenta el IVA: la tasa general es del 10 % y algunos productos de la canasta básica, como harina, arroz y leche, llevan 5 %. El precio que ve el consumidor final debe incluir el impuesto, así que indica en tu lista que tus precios ya son con IVA incluido y evita la discusión al facturar.",
    payments: [
      ["Transferencia instantánea con alias", "El cobro natural para un pedido por WhatsApp. Funciona las 24 horas entre bancos, financieras, cooperativas y billeteras, hasta ₲ 10.000.000 por operación. El alias puede ser la cédula, el RUC, el celular o el correo."],
      ["Pago con QR", "Útil en mostrador y en la entrega. Desde 2026 el Banco Central impulsa un QR interoperable, que se lee desde la aplicación de distintas entidades; consulta con tu operadora si el tuyo ya lo es."],
      ["Efectivo contra entrega", "Sigue siendo el método de confianza en la ruta, en el primer pedido y con la despensa que paga con la venta del día."],
      ["Cheque a fecha", "Aparece en pedidos grandes con clientes formales y conocidos; acéptalo solo con historial y registra la fecha de cobro."],
    ],
    credit:
      "Con la despensa, el crédito más común va de visita a visita: el vendedor entrega hoy y cobra cuando vuelve, a los siete o quince días. Con autoservicios, farmacias y restaurantes formales el plazo suele estirarse a 30 días. El riesgo está en que muchas despensas también le fían a sus vecinos, así que un mal mes del barrio termina en la cartera de la distribuidora. Las que mejor cobran siguen reglas simples: primero varias compras de contado, después un límite por cliente que sube con el buen pago, y ningún pedido nuevo a crédito si el anterior está vencido. Si das plazo, anota la fecha exacta de vencimiento en el mismo pedido y avisa uno o dos días antes, no una semana después. La guía para <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">vender a crédito a clientes mayoristas</a> desarrolla estas reglas.",
    logistics:
      "En Gran Asunción lo habitual es repartir con camión o camioneta propia por zonas fijas (\"los martes, San Lorenzo y Capiatá; los jueves, Luque y Limpio\"). Hacia el interior, las rutas siguen los grandes ejes: uno al este, por Coronel Oviedo y Caaguazú hasta Ciudad del Este, y otro al sur, por Misiones hasta Encarnación. Muchas distribuidoras hacen esos recorridos una vez por semana o cada quince días y dejan los pedidos chicos en manos de couriers, transportadoras o las encomiendas de los buses. El Chaco es un caso aparte: las distancias son largas y conviene cotizar cada envío y consolidar carga. Publica tus días de reparto por ciudad, el monto mínimo para entrega gratis y quién paga el flete por encomienda. Pide también la ubicación por WhatsApp, porque en muchos barrios y compañías la dirección escrita no alcanza para llegar.",
    fiscal:
      "En Paraguay la Dirección Nacional de Ingresos Tributarios (DNIT) está extendiendo la <strong>factura electrónica</strong> por etapas a través del sistema SIFEN. La Resolución General N.° 52 de 2026 sumó unos 3.000 contribuyentes en seis grupos, con fechas de inicio entre el 1 de junio de 2026 y el 1 de septiembre de 2027; además, las empresas que se inscriben como personas jurídicas nuevas en el RUC ya deben emitir solo en formato electrónico desde abril de 2025. Quien tiene pocas operaciones puede usar e-Kuatia'i, la solución gratuita de la DNIT. Revisa con tu contador en qué grupo estás, porque al llegar la fecha tus talonarios preimpresos dejan de servir. Para una distribuidora, lo práctico es pedir el <strong>RUC con su dígito verificador</strong> y la razón social desde el primer pedido, y saber si la venta es al contado o a crédito, porque la factura lo indica. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: recibes el pedido completo y emites el documento en tu sistema de facturación.",
    tips: [
      "<strong>Muestra cuánto se ahorra por caja.</strong> Publica el precio por unidad y el precio al completar el fardo o la caja. El despensero que ve cuánto baja su costo redondea el pedido sin que el vendedor insista.",
      "<strong>Pon tu alias en el catálogo.</strong> Un RUC o un celular se copia sin errores, a diferencia de un número de cuenta largo. Verifica siempre el dinero en tu cuenta antes de despachar: la captura es un aviso, no la confirmación.",
      "<strong>Manda el enlace el día antes de la ruta.</strong> Un mensaje corto (\"mañana pasamos por Capiatá, aquí puedes armar tu pedido\") hace que el camión salga con pedidos confirmados.",
      "<strong>Publica las ciudades del interior con su día y su mínimo.</strong> El cliente de Caaguazú o de Encarnación que sabe cuándo pasas junta su compra para ese día y el flete rinde.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Paraguay a las despensas?",
        a: "Con vendedores que visitan cada despensa por ruta en un día fijo, más pedidos de reposición por WhatsApp entre visitas. La entrega se hace en camión o camioneta propia por zonas, y con transportadoras o encomiendas para pedidos chicos del interior. Con un catálogo digital, el pedido de WhatsApp llega escrito, con presentaciones, cantidades, total y datos de entrega.",
      },
      {
        q: "¿Qué métodos de pago usan los mayoristas en Paraguay?",
        a: "Los más prácticos son la transferencia instantánea, que funciona las 24 horas, admite alias y permite hasta ₲ 10.000.000 por operación, y el efectivo contra entrega. También se usan el pago con QR en mostrador y el cheque a fecha con clientes conocidos. Conviene publicar los métodos en el catálogo y verificar cada pago en la cuenta antes de despachar.",
      },
      {
        q: "¿Una distribuidora en Paraguay está obligada a emitir factura electrónica?",
        a: "Depende del grupo que le asignó la DNIT. La obligación avanza por etapas: la Resolución General N.° 52 fijó inicios entre junio de 2026 y septiembre de 2027 para unos 3.000 contribuyentes, y las personas jurídicas nuevas emiten en formato electrónico desde abril de 2025. Un catálogo digital no emite facturas: ordena el pedido para que lo factures en tu sistema.",
      },
    ],
  },
  // ───────────────────────────── Uruguay ─────────────────────────────
  {
    name: "Uruguay",
    slug: "uruguay",
    demonymF: "uruguayas",
    metaWord: "distribuidoras",
    currency: "pesos uruguayos",
    date: "2026-12-29",
    coverImage: "/blog/equipo-computadora.jpg",
    bodyImage: "/blog/equipo-trabajando.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Uruguay: almacenes y autoservicios, precios más IVA, transferencias, cheque diferido, reparto al interior y e-Factura.",
    excerpt:
      "Almacenes, autoservicios, reparto por rutas, cheque diferido y e-Factura: así venden al mayor las distribuidoras en Uruguay y cómo ordenar sus pedidos.",
    keyPoints: [
      "Las distribuidoras en Uruguay atienden un comercio de locales chicos: los de 1 a 4 trabajadores son poco más del 90 % de los establecimientos minoristas, según CINVE.",
      "El almacén pierde peso frente a las cadenas (su peso en las compras de los hogares bajó del 31,6 % al 24,2 % entre 2006 y 2017, según el INE), así que cuidar a cada cliente vale más que sumar otro.",
      "En la lista mayorista hay que aclarar tres cosas: si el precio es en $ o en U$S, si es por unidad o por bulto, y si ya incluye el IVA (22 % o 10 %).",
      "Se cobra con transferencia, efectivo en el reparto y cheque diferido, que por ley no puede pasar de 180 días entre la emisión y la fecha de pago.",
      "Desde el 1 de enero de 2025 casi todos los contribuyentes de IVA deben facturar en formato electrónico: el catálogo ordena el pedido y tu sistema emite la e-Factura.",
    ],
    intro: [
      "Las <strong>distribuidoras en Uruguay</strong> trabajan en un mercado chico, concentrado y muy conversado, donde el almacenero conoce a su proveedor por el nombre y cambia de proveedor si le fallan dos entregas. Enfrente tienen a las grandes cadenas: según la encuesta de gastos de los hogares del Instituto Nacional de Estadística, el peso de almacenes y autoservicios bajó de 31,6 % en 2005-2006 a 24,2 % en 2016-2017. Aun así, el comercio de cercanía sigue en cada barrio y en cada pueblo del interior, y necesita que alguien le lleve yerba, bebidas, fiambres, artículos de limpieza o golosinas en cantidades que pueda pagar. Ese es el trabajo de las comercializadoras y distribuidoras uruguayas.",
      "En esta guía vemos a quién le venden, cómo arman sus precios en pesos uruguayos y qué hacen con el IVA, cómo cobran entre transferencias, efectivo y cheques diferidos, cómo organizan el reparto desde Montevideo y Canelones hacia Maldonado, Salto o Rivera, qué exige la facturación electrónica y qué cambia cuando la lista de precios deja de ser un PDF y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "La mayor parte de la venta al mayor sale de Montevideo y su área metropolitana. La Unidad Agroalimentaria Metropolitana (UAM), inaugurada en febrero de 2021 junto a la ruta 5, es la referencia en frutas y hortalizas y también reúne otros alimentos. El barrio Reus, en Villa Muñoz, es el punto clásico para comprar ropa y textiles por cantidad. Y muchos depósitos de distribuidoras e importadoras están sobre los accesos a la capital o en Canelones, desde donde es fácil salir a las rutas. En el interior, ciudades como Salto, Paysandú, Maldonado, Tacuarembó o Rivera tienen distribuidoras locales que compran en Montevideo y reparten en su zona.",
      "El día de trabajo se repite en casi todos los rubros. El vendedor o preventista visita cada comercio en un día fijo y toma el pedido; entre visitas, el almacenero escribe por WhatsApp porque se quedó sin algo; en el depósito se juntan los pedidos de los dos canales, se arma la carga y el camión sale al día siguiente. El punto débil está en el medio: pedidos en papel, audios y mensajes sueltos que alguien tiene que pasar en limpio antes de preparar la mercadería.",
      "Hay además una tensión propia de este mercado. En 2025, Cambadu, la gremial que agrupa a almaceneros, baristas y autoservicistas, reclamó en público porque algunos industriales e importadores venden directo al consumidor a precios más bajos que los de su propia cadena. Para una distribuidora es una oportunidad: el comercio de barrio busca proveedores previsibles, con precios claros y que no compitan con él. Un catálogo pensado para comercios, con precios por bulto y condiciones a la vista, transmite justamente eso.",
    ],
    buyers: [
      ["Almacenes, kioscos y minimercados", "Pedidos chicos y frecuentes de muchas referencias; compran por bulto cerrado o surtido y valoran la entrega en la puerta y un mínimo accesible."],
      ["Autoservicios y supermercados independientes", "Volumen mayor y planificado; comparan con otros proveedores, piden e-Factura con RUT y negocian plazo."],
      ["Bares, rotiserías, panaderías y restaurantes", "Reposición varias veces por semana de bebidas, aceite, harina, fiambres y descartables, con entrega temprano."],
      ["Comercios de la costa en temporada", "Compran fuerte desde diciembre hasta febrero en Maldonado, Rocha y la Costa de Oro; necesitan saber el stock real y el día exacto de entrega."],
      ["Revendedores por Instagram y WhatsApp", "Compran por docena o surtido y necesitan fotos y precios que puedan usar con sus propios clientes."],
    ],
    pains: [
      "<strong>\"¿Ese precio es más IVA?\":</strong> entre $ 1.000 más IVA y $ 1.000 con IVA incluido hay hasta $ 220 de diferencia. Si la lista no lo aclara, la discusión aparece con la factura en la mano.",
      "<strong>Pesos y dólares en la misma lista:</strong> un $ y un U$S se confunden fácil en una foto reenviada, sobre todo en artículos importados, bazar o electrónica.",
      "<strong>El pedido que llega en tres partes:</strong> un audio a la mañana, una foto del cuaderno al mediodía y un \"súmale dos más\" a la noche. Alguien lo arma a mano y algo se pierde.",
      "<strong>El interior que se entera tarde:</strong> al cliente de Artigas o de Treinta y Tres le confirman que no hay stock cuando el camión ya salió.",
      "<strong>La temporada que desordena todo:</strong> en verano los pedidos de la costa se multiplican y el mismo equipo tiene que responder precios, confirmar stock y coordinar entregas a la vez.",
    ],
    currencyNote:
      "En Uruguay la venta mayorista de consumo diario se cotiza en pesos, y muchos productos importados se cotizan en dólares. Si manejas las dos monedas, escribe siempre el símbolo completo ($ para pesos, U$S para dólares) y aclara qué cotización usas para cobrar. Con el IVA pasa algo parecido: la tasa básica es del 22 % y la mínima del 10 %, que se aplica a una lista corta donde están el arroz, el aceite, la harina, los fideos, el azúcar, la yerba, el café y la carne. Entre comercios es común hablar de \"precio más IVA\", así que elige un criterio, escríbelo en la descripción del catálogo y mantenlo en todos los productos. Por último, separa las presentaciones: un refresco puede venderse por unidad, por funda o por pallet, y cada una tiene su precio. Una escala por cantidad, como la de este ejemplo, evita tener que explicarlo en cada chat.",
    payments: [
      ["Transferencia bancaria", "El cobro natural para un pedido por WhatsApp. Las instantáneas funcionan las 24 horas, todos los días; el tope por operación y el costo dependen de cada banco, así que confírmalos antes de ofrecerlas para pedidos grandes."],
      ["Efectivo contra entrega", "Sigue siendo habitual en el reparto y en el primer pedido. En operaciones muy grandes la ley limita cuánto se puede pagar en efectivo: consulta el tope vigente con tu contador."],
      ["Cheque diferido", "Se usa con autoservicios y clientes formales. Entre la fecha de emisión y la de pago no pueden pasar más de 180 días. Acéptalo solo con historial de compra."],
      ["Mercado Pago, tarjeta o QR", "Práctico en mostrador y para revendedores que compran poco. Calcula la comisión antes de aplicarlo sobre un precio mayorista."],
    ],
    credit:
      "La cuenta corriente es parte del trato con el comercio de barrio: el almacenero recibe hoy y paga en la próxima visita, a los siete o quince días. Con autoservicios y restaurantes formales el plazo suele estirarse a 30 días, a veces con cheque diferido. Los cheques, de todos modos, pierden terreno: según el informe de pagos minoristas del Banco Central, en el segundo semestre de 2025 las operaciones con cheque cayeron 12 % en un año, mientras que las transferencias instantáneas se duplicaron y llegaron a 34 millones. Eso favorece a la distribuidora, porque una transferencia se ve en la cuenta el mismo día. Sirven las reglas simples: las primeras compras de contado, un límite por cliente que sube con el buen pago y ningún pedido nuevo a crédito si el anterior está vencido. La guía para <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">vender a crédito a clientes mayoristas</a> desarrolla cada una, y si ya tienes atrasos, revisa cómo <a href=\"/blog/ventas-por-whatsapp/como-cobrar-a-clientes-morosos-por-whatsapp-2026\">cobrar a clientes morosos por WhatsApp</a>.",
    logistics:
      "En Montevideo y Canelones lo habitual es el reparto propio por zonas y días fijos (\"martes, Cerro y La Teja; jueves, Las Piedras y La Paz\"). Hacia el interior mandan las rutas: la 1 hacia Colonia, la 3 hacia Paysandú y Salto, la 5 hacia Durazno, Tacuarembó y Rivera, la 8 hacia Minas, Treinta y Tres y Melo, y la 9 hacia Rocha y el Chuy. Las distancias son cortas comparadas con las de los países vecinos, pero un camión a medio cargar hasta Artigas igual pierde plata. Por eso muchas distribuidoras hacen esos recorridos una vez por semana o cada quince días y envían los pedidos chicos por agencias de encomiendas como DAC o UES. Publica tus días por ciudad, el monto mínimo para entrega sin cargo y quién paga la encomienda. En diciembre, adelanta el calendario de la costa: el cliente de Punta del Diablo que conoce tu última entrega antes de las fiestas compra a tiempo. Si estás armando los recorridos, sirve la guía para <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">organizar las rutas de vendedores</a>.",
    fiscal:
      "En Uruguay la <strong>facturación electrónica</strong> ya es la regla. La Dirección General Impositiva (DGI) fijó el 31 de diciembre de 2024 como límite para incorporar a los contribuyentes de IVA que faltaban, incluidos los de IVA Mínimo, y desde el 1 de enero de 2025 quien se inscribe como contribuyente de IVA debe emitir en formato electrónico desde el comienzo. Quedan fuera algunos casos, como el Monotributo y el Monotributo Social MIDES. Para una distribuidora, la diferencia práctica está en el comprobante: la <strong>e-Factura</strong> se usa cuando el cliente es un contribuyente identificado con RUT, y el <strong>e-Ticket</strong> cuando es consumidor final. Pide entonces el RUT y la razón social en el primer pedido y guárdalos con la ficha del cliente. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: recibes el pedido completo y emites el comprobante en tu sistema de facturación habilitado. Ante cualquier duda sobre tu régimen, confirma con tu contador.",
    tips: [
      "<strong>Escribe el criterio de IVA una sola vez y bien visible.</strong> \"Todos los precios son más IVA\" o \"IVA incluido\" en la descripción del catálogo ahorra la pregunta que más se repite.",
      "<strong>Manda el enlace el día antes del reparto.</strong> Un mensaje corto (\"mañana estamos en Las Piedras, aquí puedes armar tu pedido\") hace que el camión salga con pedidos confirmados y no con suposiciones.",
      "<strong>Prepara la temporada en noviembre.</strong> Crea una categoría para los productos de verano, carga el stock real y comparte el enlace con tus clientes de la costa antes de que todos pidan a la vez.",
      "<strong>Demuéstrale al almacenero que no compites con él.</strong> Pon un pedido mínimo, vende por bulto y muéstrale cuánto baja su costo al completar la caja. Es un argumento que un proveedor con venta directa al público no puede dar.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Uruguay a los almacenes y autoservicios?",
        a: "Con vendedores o preventistas que visitan cada comercio en un día fijo, más pedidos de reposición por WhatsApp entre visitas. En Montevideo y Canelones entregan con reparto propio por zonas; al interior llegan con rutas semanales o quincenales y agencias de encomiendas. Con un catálogo digital, el pedido llega escrito, con presentaciones, cantidades, total y datos de entrega.",
      },
      {
        q: "¿Los precios mayoristas en Uruguay se publican con IVA o sin IVA?",
        a: "Entre comercios es común cotizar \"más IVA\", mientras que al consumidor final se le muestra el precio con el impuesto incluido. La tasa básica es del 22 % y la mínima del 10 % para algunos alimentos, como arroz, aceite, harina, yerba y azúcar. Lo importante es usar un solo criterio y aclararlo en el catálogo para que no haya diferencias al facturar.",
      },
      {
        q: "¿Una distribuidora en Uruguay está obligada a emitir factura electrónica?",
        a: "En general, sí. Desde el 1 de enero de 2025 los contribuyentes de IVA, incluidos los de IVA Mínimo, deben ser emisores electrónicos, con excepciones como el Monotributo. Las ventas a empresas con RUT se documentan con e-Factura y las ventas a consumidores finales con e-Ticket. Un catálogo digital no emite comprobantes: ordena el pedido para que lo factures en tu sistema.",
      },
    ],
  },
  // ───────────────────────────── Nicaragua ─────────────────────────────
  {
    name: "Nicaragua",
    slug: "nicaragua",
    demonymF: "nicaragüenses",
    metaWord: "distribuidoras",
    currency: "córdobas",
    date: "2027-01-01",
    coverImage: "/blog/emprendedora.jpg",
    bodyImage: "/blog/catalogo-movil.jpg",
    metaDescription:
      "Cómo venden las distribuidoras en Nicaragua: pulperías y mercados, precios en córdobas, transferencias, crédito, rutas a los departamentos y facturación.",
    excerpt:
      "Pulperías, mercados, precios obligatorios en C$, crédito corto y rutas a los departamentos: así venden al mayor las distribuidoras en Nicaragua.",
    keyPoints: [
      "Las distribuidoras en Nicaragua venden sobre todo a pulperías, misceláneas y tramos de mercado: comercios pequeños, los más numerosos del país, que compran poco y seguido.",
      "Desde el 1 de enero de 2025, todo el que ofrece bienes o servicios en el país debe indicar sus precios en córdobas con el símbolo C$, por resolución del Banco Central.",
      "El tipo de cambio oficial sigue fijo en C$ 36.6243 por dólar durante 2027, así que convertir una lista con costos en dólares es más simple que en otros países.",
      "Se cobra con efectivo en la ruta, transferencia entre bancos y cheque con clientes formales; el crédito a la pulpería conviene darlo de visita a visita.",
      "La factura sale de talonarios de imprenta autorizada o de un sistema computarizado autorizado por la DGI: el catálogo ordena el pedido, no emite la factura.",
    ],
    intro: [
      "Las <strong>distribuidoras en Nicaragua</strong> viven de un cliente que abre temprano, cierra tarde y casi nunca tiene bodega: la pulpería. El país suma más de 150 supermercados, según el informe del sector minorista que publicó el Departamento de Agricultura de Estados Unidos (USDA) a fines de 2025, pero el mismo documento señala que las tiendas de formato pequeño, pulperías incluidas, son el tipo de punto de venta más numeroso. Cada una necesita que alguien le lleve arroz, aceite, gaseosas, jabón o galletas en cantidades que pueda pagar hoy. Ese es el trabajo de las comercializadoras y distribuidoras nicaragüenses: comprar por volumen y vender por caja, por fardo, por quintal o por docena.",
      "En esta guía vemos a quién le venden, por qué la lista de precios tiene que estar en córdobas, cómo cobran y dan crédito, cómo organizan el reparto desde Managua hacia León, Estelí, Matagalpa o la Costa Caribe, qué documento se entrega con la venta y qué cambia cuando la lista deja de ser una foto reenviada y pasa a ser un catálogo digital con pedidos ordenados por WhatsApp.",
    ],
    howTheySell: [
      "El centro del comercio mayorista es Managua, y dentro de Managua, sus mercados. El Oriental es el más grande: en 2022 la alcaldía contaba 11,190 tramos fijos y más de 350 tiendas de dos o más pisos, donde se surten comerciantes de todo el país. El Mercado de Mayoreo, al este de la ciudad, sumaba otros 1,715 tramos fijos y es punto de salida hacia el norte y el centro. A eso se agregan las bodegas de importadoras y distribuidoras sobre la Carretera Norte, y los mayoristas de cabeceras como León, Chinandega, Estelí, Matagalpa o Juigalpa, que compran en la capital y reparten en su zona.",
      "El día de trabajo se parece en casi todos los rubros. Un vendedor recorre su ruta y visita cada pulpería en un día fijo, con la lista en el teléfono o en una hoja; entre visitas, la dueña escribe por WhatsApp porque se le terminó el aceite; en la bodega alguien junta los pedidos de los dos canales, revisa existencias y arma la carga; y el camión sale al día siguiente. Lo que más tiempo se lleva es el medio: audios, fotos de cuaderno y mensajes sueltos que hay que pasar en limpio antes de preparar la mercadería.",
      "La competencia también cambió. En los últimos años abrieron en todo el país tiendas que importan directo desde China, y la prensa nicaragüense recoge quejas de comerciantes locales que no logran igualar sus precios en bazar, ropa o artículos para el hogar. Una distribuidora difícilmente gana esa pelea solo con el precio. La gana con lo que el importador de mostrador no da: entrega en la puerta, surtido en cantidades pequeñas, crédito a quien paga bien y una respuesta rápida cuando la pulpería pregunta qué hay.",
    ],
    buyers: [
      ["Pulperías y misceláneas", "Pedidos semanales o más seguidos, de muchas referencias en pocas unidades; valoran la entrega en la puerta, un mínimo accesible y el crédito corto."],
      ["Tramos de mercado en los departamentos", "Compran por caja, fardo o quintal para revender al detalle y a otras pulperías; comparan precios con varios proveedores."],
      ["Minisúper, farmacias y ferreterías", "Pedidos planificados y más grandes; piden factura con RUC y suelen negociar plazo."],
      ["Comedores, fritangas y restaurantes", "Reposición frecuente de aceite, arroz, bebidas, carnes y desechables, con entrega a primera hora."],
      ["Revendedores por WhatsApp y Facebook", "Compran por docena o surtido y necesitan fotos y precios que puedan reenviar a sus propios clientes."],
    ],
    pains: [
      "<strong>La lista en dólares que ya no se puede usar:</strong> si tus precios siguen solo en US$, cada cliente saca su propia cuenta y además incumples la regla de mostrarlos en C$.",
      "<strong>\"¿A cómo la caja y a cómo la unidad?\":</strong> cuando la lista no separa presentaciones, la misma pregunta llega veinte veces al día.",
      "<strong>El pedido repartido en tres mensajes:</strong> un audio en la mañana, una foto al mediodía y un \"agrégale dos más\" en la noche. Alguien lo arma a mano y algo se pierde.",
      "<strong>El cliente lejano que pide a ciegas:</strong> la pulpería de Jinotega, Nueva Guinea o Siuna se entera de que no había producto cuando el camión ya salió.",
      "<strong>La libreta de fiado:</strong> saldos anotados en un cuaderno que solo entiende el vendedor, y que se complican el día que ese vendedor falta.",
    ],
    currencyNote:
      "En Nicaragua el precio se publica en córdobas, y no es solo una costumbre. La resolución CD-BCN-LXX-1-24 del Banco Central obliga, desde el 1 de enero de 2025, a que todo el que ofrezca bienes o servicios en el país indique sus precios en córdobas con el símbolo <strong>C$</strong>. Si importas o compras en dólares, la cuenta es sencilla porque el tipo de cambio oficial está congelado: C$ 36.6243 por dólar, y el Banco Central ya anunció que seguirá igual durante 2027. Una caja que fijaste en US$ 10 equivale a C$ 366.24 al cambio oficial; redondéala a un número fácil de cobrar y publica ese. Ojo con una confusión típica: escribe siempre \"C$\" completo, nunca \"$\" a secas, que muchos leen como dólares. Con el IVA pasa algo parecido: la tasa general es del 15 % y varios alimentos básicos están exentos, así que aclara en la descripción del catálogo si tus precios ya lo incluyen. Por último, separa la unidad, la docena, el fardo y la caja, y publica cuánto baja el precio al subir la cantidad, como en este ejemplo.",
    payments: [
      ["Efectivo contra entrega", "Sigue siendo lo normal en la ruta, en el primer pedido y con la pulpería que paga con la venta del día. Lleva un recibo por cada cobro."],
      ["Transferencia bancaria", "La más práctica para un pedido por WhatsApp. Es directa si los dos usan el mismo banco; entre bancos distintos se hace por ACH, con horarios y comisiones que dependen de cada entidad. Publica cuentas en más de un banco si puedes."],
      ["Cheque", "Común con minisúper, farmacias y empresas. Acéptalo solo de clientes con historial y espera a que se acredite antes de soltar el siguiente pedido grande."],
      ["Tarjeta y billetera digital", "Útiles en mostrador y con revendedores. Los cobros con tarjeta se liquidan en córdobas. Calcula la comisión antes de aplicarla sobre un precio mayorista."],
    ],
    credit:
      "La pulpería le fía al vecino y espera que el proveedor también le dé un respiro, así que el crédito más sano es el de visita a visita: entregas hoy y cobras en la próxima ruta, a los siete o quince días. Con minisúper, farmacias y ferreterías formales el plazo suele llegar a 30 días. Las reglas que funcionan son simples: las primeras compras de contado, un límite por cliente que sube con el buen pago y ningún pedido nuevo a crédito si el anterior está vencido. Cobrar a distancia, además, es cada vez más fácil: según el Banco Central, en el cuarto trimestre de 2025 la banca móvil registró 22.7 millones de operaciones, 36 % más que un año antes. Recuérdale al cliente el saldo un día antes de la visita y muchos te pagarán desde el teléfono. La guía para <a href=\"/blog/emprender/como-vender-a-credito-a-clientes-mayoristas-2026\">vender a crédito a clientes mayoristas</a> desarrolla cada regla, y si ya tienes atrasos, revisa cómo <a href=\"/blog/ventas-por-whatsapp/como-cobrar-a-clientes-morosos-por-whatsapp-2026\">cobrar a clientes morosos por WhatsApp</a>.",
    logistics:
      "En Managua, Masaya y Granada lo habitual es repartir con camión o camioneta propia por zonas y días fijos (\"martes, Ciudad Sandino; jueves, Masaya y Masatepe\"). Hacia los departamentos mandan los ejes de carretera: al occidente, León y Chinandega; al norte, Sébaco, Estelí, Somoto y Ocotal, con el desvío a Matagalpa y Jinotega; al sur, Rivas; y al este, Boaco, Juigalpa y el camino a Nueva Guinea y Bluefields. Muchas distribuidoras hacen esas rutas una vez por semana o cada quince días y mandan los pedidos pequeños como encomienda en los buses que salen de los mercados de Managua. La Costa Caribe es un caso aparte: los viajes son largos y la lluvia los complica, así que cotiza cada envío y junta carga. Publica tus días por ciudad, el monto mínimo para entrega gratis y quién paga la encomienda. Pide también la ubicación por WhatsApp, porque una dirección como \"de donde fue el cine, dos cuadras al lago\" no le sirve a un chofer nuevo. Si estás armando los recorridos, usa la guía para <a href=\"/blog/emprender/como-organizar-las-rutas-de-vendedores-de-una-distribuidora-2026\">organizar las rutas de vendedores</a>.",
    fiscal:
      "A diferencia de otros países de la región, en Nicaragua <strong>la factura electrónica todavía no es obligatoria</strong>. Lo que se usa son dos formatos: facturas en talonario, hechas en una imprenta autorizada, o facturas de un <strong>sistema computarizado que la Dirección General de Ingresos (DGI) autoriza</strong> para cada negocio. En los dos casos la numeración es consecutiva y el documento lleva tu nombre y RUC, la fecha, el detalle de la venta y el IVA por separado cuando corresponde. Si tu cliente es una empresa, pídele el <strong>RUC y la razón social</strong> en el primer pedido. También cuenta el régimen: la cuota fija está pensada para negocios pequeños, con ingresos de hasta C$ 100,000 al mes, y sus comprobantes no desglosan el IVA. Una distribuidora que crece suele superar ese tope y pasar al régimen general, así que conviene preparar el cambio con tu contador antes de que llegue. El catálogo digital ordena pedidos y cobros, pero <strong>no emite la factura</strong>: recibes el pedido completo y haces el documento con tu talonario o tu sistema autorizado. Las reglas pueden cambiar; confirma tu caso con la DGI o con tu contador.",
    tips: [
      "<strong>Pasa toda tu lista a C$ de una sola vez.</strong> Multiplica tus precios en dólares por el tipo de cambio oficial en Excel, redondea e importa el archivo. Con el cambio congelado, solo tendrás que tocarla cuando cambien tus costos.",
      "<strong>Manda el enlace el día antes de la ruta.</strong> Un mensaje corto (\"mañana pasamos por Masatepe, aquí puedes armar tu pedido\") hace que el camión salga con pedidos confirmados y no con suposiciones.",
      "<strong>Arma un surtido para pulpería.</strong> Un paquete con varias referencias de alta rotación y un solo precio le sirve a la que no puede comprar una caja de cada cosa, y a ti te sube el pedido.",
      "<strong>Adelanta diciembre.</strong> Las Purísimas y la Navidad juntan la demanda de dulces, bebidas y desechables en pocas semanas. Crea una categoría de temporada en noviembre, con stock real, y compártela antes de que todos pidan a la vez.",
    ],
    faqs: [
      {
        q: "¿Cómo venden las distribuidoras en Nicaragua a las pulperías?",
        a: "Con vendedores que visitan cada pulpería por ruta en un día fijo, más pedidos de reposición por WhatsApp entre visitas. En Managua y alrededores entregan con camión o camioneta propia; a los departamentos llegan con rutas semanales o quincenales y con encomiendas en bus para pedidos pequeños. Con un catálogo digital, el pedido llega escrito, con presentaciones, cantidades, total y datos de entrega.",
      },
      {
        q: "¿Los precios mayoristas en Nicaragua deben estar en córdobas o en dólares?",
        a: "En córdobas. Desde el 1 de enero de 2025, una resolución del Banco Central de Nicaragua exige que quien ofrece bienes o servicios en el país indique sus precios en córdobas con el símbolo C$. Si tus costos son en dólares, puedes convertirlos al tipo de cambio oficial, que se mantiene en C$ 36.6243 por dólar durante 2027.",
      },
      {
        q: "¿Es obligatoria la factura electrónica en Nicaragua?",
        a: "No por ahora. Las ventas se documentan con facturas de talonario hechas en una imprenta autorizada o con un sistema computarizado que la DGI autoriza para cada negocio. Un catálogo digital no reemplaza ninguna de las dos: ordena el pedido para que lo factures con tu talonario o tu sistema. Confirma tu caso con la DGI o con tu contador.",
      },
    ],
  },
];

const SHARED_FAQS: BlogFaq[] = [
  {
    q: "¿Puedo crear gratis un catálogo para mi comercializadora?",
    a: "Sí. El plan gratuito de CatalogoHoy incluye 1 catálogo con hasta 10 productos, enlace propio y pedidos por WhatsApp, sin tarjeta de crédito. Sirve para probar la mecánica con tus productos de mayor rotación; los planes pagos amplían productos (100, 500 o ilimitados) y funciones.",
  },
  {
    q: "¿Puedo poner precios distintos según la cantidad que compra el cliente?",
    a: "Sí. Cada producto puede tener precios al por mayor por rangos de cantidad, por ejemplo un precio por unidad, otro desde 6 y otro desde 12. El catálogo muestra la escala y el cliente elige su tramo al agregar el producto al carrito. Se usa en productos sin variantes.",
  },
  {
    q: "¿Cómo cargo una lista de cientos de productos sin hacerlo uno por uno?",
    a: "Con la importación masiva: subes tu lista en Excel (o un PDF) y la IA de CatalogoHoy reconoce las columnas de nombre, precio, stock y categoría y crea los productos. Después puedes ajustar precios en lote por categoría cuando cambian tus costos.",
  },
];

const buildArticle = (c: DistribCountry): BlogArticle => ({
  slug: `asi-venden-las-comercializadoras-y-distribuidoras-en-${c.slug}-2026`,
  category: "por-pais",
  title: `Así venden las comercializadoras y distribuidoras en ${c.name} (2026)`,
  metaTitle: `Así venden las ${c.metaWord} en ${c.name} 2026`,
  metaDescription: c.metaDescription,
  excerpt: c.excerpt,
  author: "Equipo de CatalogoHoy",
  date: c.date ?? "2026-12-02",
  readMinutes: 10,
  coverTitle: `Así venden en ${c.name}`,
  coverAccent: `en ${c.name}`,
  coverTagline: "Comercializadoras y distribuidoras 2026",
  coverImage: c.coverImage,
  keyPoints: c.keyPoints,
  blocks: [
    { type: "p", html: c.intro[0] },
    { type: "p", html: c.intro[1] },

    { type: "h2", id: "como-venden", text: `Cómo venden hoy las ${c.metaWord} en ${c.name}` },
    ...c.howTheySell.map((html) => ({ type: "p" as const, html })),

    { type: "h2", id: "clientes", text: "A quién le venden y cómo compra cada cliente" },
    {
      type: "table",
      headers: ["Cliente", "Cómo compra"],
      rows: c.buyers.map(([who, how]) => [who, how]),
    },
    {
      type: "p",
      html: `Cada tipo de cliente compra distinto, pero todos hacen las mismas tres preguntas: <strong>¿a cuánto?, ¿hay?, ¿cuándo me llega?</strong> La comercializadora que responde esas tres cosas sin que nadie tenga que escribir un mensaje es la que se queda con el pedido.`,
    },

    { type: "h2", id: "problemas", text: `Los problemas de siempre en la venta al mayor en ${c.name}` },
    { type: "ul", items: c.pains },
    {
      type: "p",
      html: `Todos estos problemas tienen la misma raíz: la información (precios, escala por cantidad, stock, métodos de pago, días de entrega) vive en la cabeza del vendedor o en un archivo que se desactualiza, no en un lugar que el cliente pueda consultar solo. Si hoy trabajas con un PDF, la comparativa <a href="/blog/catalogo-digital/catalogo-pdf-vs-catalogo-online-2026">catálogo PDF vs catálogo online</a> explica por qué se queda corto.`,
    },

    { type: "h2", id: "precios", text: `Precios en ${c.currency} y escala de mayoreo` },
    { type: "p", html: c.currencyNote },
    {
      type: "table",
      headers: ["Cantidad", "Precio por unidad", "Qué logra"],
      rows: [
        ["1 a 5 unidades", "Precio base", "El cliente prueba sin comprometerse."],
        ["6 a 11 unidades", "Precio de medio mayoreo", "Empuja a redondear a media docena."],
        ["12 o más (o por caja)", "Precio de mayoreo", "Sube el ticket y premia al cliente fijo."],
      ],
    },
    {
      type: "cta",
      title: `Crea el catálogo de tu comercializadora en ${c.name}`,
      text: "Escala de precios por cantidad, stock real y pedidos que llegan ordenados a tu WhatsApp. Empieza gratis, sin tarjeta.",
      button: "Crear mi catálogo gratis",
    },

    { type: "h2", id: "cobros", text: "Cómo cobran: métodos de pago y crédito" },
    {
      type: "table",
      headers: ["Método", "Uso en la venta al mayor"],
      rows: c.payments.map(([m, how]) => [m, how]),
    },
    { type: "p", html: c.credit },
    {
      type: "p",
      html: `En CatalogoHoy publicas tus métodos de pago en el catálogo para que el cliente sepa cómo pagar <em>antes</em> de confirmar. Si das crédito, puedes activar la opción de <strong>contado y crédito en el checkout</strong>: el cliente elige cómo quiere pagar al hacer el pedido, y puedes exigir un mínimo de compras previas antes de que alguien pueda pedir a crédito. Las ventas a crédito quedan registradas con su saldo, para cobrarlas sin depender de la libreta. Para más ideas sobre cobros, mira la <a href="/blog/ventas-por-whatsapp/como-cobrar-por-whatsapp-metodos-de-pago-2026">guía para cobrar por WhatsApp</a>.`,
    },

    { type: "h2", id: "logistica", text: "Despacho y logística" },
    { type: "p", html: c.logistics },
    {
      type: "img",
      src: c.bodyImage,
      alt: `Comercializadora preparando y despachando pedidos al por mayor en ${c.name}`,
      caption: "Con zonas y tarifas publicadas, el cliente sabe cuánto paga de envío y cuándo recibe antes de pedir.",
    },
    {
      type: "p",
      html: "En el catálogo puedes configurar tus zonas y tarifas de envío (o \"a coordinar\" para cotizar por WhatsApp) y, si quieres, que el cliente elija la fecha de entrega en el checkout. El costo se suma solo al pedido y tu ruta se arma con información completa.",
    },

    { type: "h2", id: "catalogo-digital", text: `Cómo un catálogo digital ordena la venta mayorista en ${c.name}` },
    {
      type: "ul",
      items: [
        "<strong>Escala por cantidad publicada:</strong> cada producto muestra sus precios por rango y el cliente elige el suyo al pedir. Se acaba la negociación repetida.",
        "<strong>Pedidos de 40 líneas en un solo mensaje:</strong> el cliente arma su pedido y te llega al WhatsApp con productos, cantidades, total y datos de entrega. Nada que transcribir.",
        "<strong>Stock que se descuenta solo:</strong> con cada venta (también por variante, si manejas tallas o colores), así no confirmas lo que no tienes.",
        "<strong>Tu lista de Excel se importa con IA</strong> y los aumentos se aplican en lote por categoría: el mismo enlace queda al día para todos.",
        "<strong>Cada vendedor con su enlace:</strong> en los planes Pro y Avanzado, cada vendedor tiene un link propio al mismo catálogo; los pedidos que entran por ahí le llegan a él y la comisión se calcula sola.",
      ],
    },
    {
      type: "p",
      html: `Todos los pedidos quedan en el panel de órdenes, con su cliente y su historial, y se exportan a Excel para cuadrar la semana. Si además atiendes mostrador, el plan Avanzado suma punto de venta (POS) con el mismo inventario. La guía de <a href="/blog/por-rubro/catalogo-digital-para-mayoristas-y-distribuidoras-2026">catálogo digital para mayoristas y distribuidoras</a> entra en detalle en cada función.`,
    },

    { type: "h2", id: "facturacion", text: "Facturación: lo que el catálogo hace y lo que no" },
    { type: "p", html: c.fiscal },

    { type: "h2", id: "consejos", text: `4 consejos para comercializadoras en ${c.name}` },
    { type: "ol", items: c.tips },

    { type: "h2", id: "planes", text: "Qué plan le conviene a una comercializadora" },
    {
      type: "table",
      headers: ["Plan", "Precio", "Productos", "Para quién"],
      rows: [
        ["Gratis", "$0 para siempre", "10 productos, 1 catálogo", "Probar la mecánica con tu línea principal."],
        ["Básico", "$11.99/mes", "100 productos", "Comercializadora con catálogo corto y mucha rotación."],
        ["Pro", "$19.99/mes", "500 productos, 2 miembros", "La distribuidora típica con varias líneas y vendedores."],
        ["Avanzado", "$34.99/mes (prueba 7 días)", "Ilimitados, POS, CRM de chats, dominio propio", "Catálogo grande, mostrador y equipo de ventas."],
      ],
    },
    {
      type: "p",
      html: "El pago anual tiene 40% de descuento en todos los planes. La comparación completa está en la <a href=\"/pricing\">página de precios</a>.",
    },

    { type: "h2", id: "empezar", text: "De la lista de precios al primer pedido ordenado" },
    {
      type: "ol",
      items: [
        "Crea tu cuenta gratis en <a href=\"https://auth.catalogohoy.com/signup\">auth.catalogohoy.com/signup</a> y reserva tu enlace (tucomercializadora.catalogohoy.com).",
        "Importa tu lista de precios desde Excel o PDF: la IA crea los productos y tú solo revisas.",
        "Configura la escala por cantidad en tus productos de mayor rotación.",
        "Carga el stock real, tus métodos de pago y tus zonas de entrega.",
        "Pasa el enlace a tus vendedores y a tus clientes fijos, y fíjalo en tu WhatsApp Business.",
        "Cuando alguien pida \"la lista\", responde con el enlace: siempre al día.",
      ],
    },
    {
      type: "p",
      html: `Si todavía no tienes catálogo, la <a href="/blog/por-pais/como-crear-un-catalogo-digital-gratis-en-${c.slug}-2026">guía para crear un catálogo digital gratis en ${c.name}</a> cubre lo básico, y la guía de <a href="/blog/catalogo-digital/catalogo-gratis-para-comercializadoras-2026">catálogo gratis para comercializadoras</a> te lleva paso a paso.`,
    },
    {
      type: "cta",
      title: "Tu lista de precios, convertida en pedidos",
      text: `Únete a las comercializadoras de ${c.name} que ya reciben pedidos ordenados por WhatsApp. Gratis para empezar.`,
      button: "Empezar gratis",
    },
  ],
  faqs: [...c.faqs, ...SHARED_FAQS],
  sources: [
    "Normativa pública de facturación electrónica de la autoridad tributaria de cada país",
    "Adopción de pagos digitales y mensajería en Latinoamérica — reportes públicos de bancos centrales y GSMA",
  ],
});

export const DISTRIBUTOR_COUNTRY_ARTICLES: BlogArticle[] = COUNTRIES.map(buildArticle);
