import type { Category } from "../types";

export const cobranza: Category = {
  slug: "cobranza",
  title: "Ventas a crédito y cobranza",
  description:
    "Vende fiado con control: marca órdenes A crédito, arma planes de cuotas, mira cuánto te deben y recuérdales el pago a tus clientes por WhatsApp.",
  icon: "HandCoins",
  articles: [
    {
      slug: "vender-a-credito",
      title: "Vender a crédito (fiado)",
      description: "Cómo registrar una venta que tu cliente te paga después.",
      related: ["plan-de-cuotas", "ver-lo-que-te-deben", "recordar-pago"],
      blocks: [
        {
          type: "paragraph",
          text: "Una orden **A crédito** es una venta que ya entregaste pero que el cliente te paga después. Cuenta como venta y **descuenta el stock**, pero queda separada como dinero **por cobrar** hasta que la marques como **Completada**.",
        },
        {
          type: "steps",
          items: [
            { text: "Entra a **Órdenes** y crea la orden (o abre una que ya exista)." },
            { text: "En **Estado de la orden** elige **A crédito**." },
            { text: "Opcional: arma un **plan de cuotas** con las fechas de pago acordadas." },
            { text: "Guarda. La orden aparece con su chip de crédito en la lista." },
            { text: "Cuando el cliente termine de pagar, cámbiala a **Completada**." },
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Catálogo Hoy no cobra por ti: el pago lo coordinas directamente con tu cliente (efectivo, pago móvil, Zelle, etc.). La plataforma te ayuda a llevar el control y a recordarle.",
        },
      ],
    },
    {
      slug: "plan-de-cuotas",
      title: "Plan de pago en cuotas",
      description: "Reparte una venta a crédito en varias fechas de pago.",
      related: ["vender-a-credito", "cobranza-automatica"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En una orden con estado **A crédito**, busca la sección **Plan de pago (cuotas)**." },
            { text: "Agrega las cuotas con su **Fecha de pago** y monto, o usa **Repartir en partes iguales**." },
            { text: "Guarda la orden." },
          ],
        },
        {
          type: "paragraph",
          text: "Con las fechas cargadas sabes qué cuota está por vencer o vencida, y los avisos de cobranza usan esa fecha.",
        },
      ],
    },
    {
      slug: "ver-lo-que-te-deben",
      title: "Ver cuánto te deben",
      description: "El resumen por cobrar de tus ventas a crédito.",
      related: ["vender-a-credito", "recordar-pago"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En **Órdenes**, filtra por el estado **A crédito**." },
            { text: "Arriba de la lista verás el resumen **Por cobrar**: cuánto te deben en total y cuántas órdenes son." },
          ],
        },
        {
          type: "paragraph",
          text: "En **Órdenes → Métricas** también aparece la tarjeta **A crédito (por cobrar)** junto a tus ventas completadas.",
        },
        {
          type: "note",
          variant: "tip",
          text: "Si un cliente pidió pagar a crédito desde tu catálogo, su orden llega como **Pendiente** con la etiqueta **Solicitó crédito**. Tú decides si se la entregas a crédito.",
        },
      ],
    },
    {
      slug: "recordar-pago",
      title: "Recordarle el pago a un cliente por WhatsApp",
      description: "Envía un recordatorio de pago o la factura de una orden con un clic.",
      related: ["cobranza-automatica", "ver-lo-que-te-deben"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En **Órdenes**, abre el menú **⋯** de la orden." },
            { text: "Elige **Recordar pago** para enviarle al cliente un mensaje con el monto pendiente, o **Enviar factura** para mandarle el PDF de la orden." },
            { text: "Confirma. El mensaje le llega a su WhatsApp." },
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Disponible en los planes pagos. El cliente necesita tener un número de WhatsApp en la orden.",
        },
      ],
    },
    {
      slug: "cobranza-automatica",
      title: "Cobranza automática por WhatsApp",
      description: "Que tus clientes reciban solos el aviso cuando se acerca o pasa la fecha de pago.",
      related: ["recordar-pago", "plan-de-cuotas"],
      blocks: [
        {
          type: "paragraph",
          text: "Con el complemento **Cobranza automática por WhatsApp**, Catálogo Hoy le escribe a cada cliente que te debe: un aviso antes de que venza, otro el día que vence y, si sigue sin pagar, cada cierto tiempo hasta que pague. Si un cliente tiene varias órdenes a crédito, recibe un solo mensaje con el total.",
        },
        {
          type: "steps",
          items: [
            { text: "Entra a **Mi perfil → Notificaciones**." },
            { text: "En **Cobranza automática por WhatsApp** configura el plazo para pagar, cuántos días antes avisar y cada cuánto repetir cuando ya está vencida." },
            { text: "Ahí mismo ves cuántos clientes te deben, cuántos recordatorios se enviaron y quién pidió no recibir más." },
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Es un complemento con costo mensual aparte. Escríbenos por soporte para activarlo. El cliente siempre puede pedir no recibir más avisos.",
        },
        {
          type: "paragraph",
          text: "Aunque no tengas el complemento, a ti como dueño te llega un aviso cuando tienes órdenes a crédito vencidas (puedes apagarlo en **Mi perfil → Notificaciones**).",
        },
      ],
    },
    {
      slug: "contado-o-credito-en-el-catalogo",
      title: "Que el cliente elija contado o crédito al comprar",
      description: "Activa la opción de pagar a crédito en el checkout de tu catálogo.",
      related: ["vender-a-credito", "ver-lo-que-te-deben"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "Entra a **Editar catálogo → Pagos**." },
            { text: "En la tarjeta **Contado y crédito**, activa la opción de crédito." },
            { text: "Opcional: pide un mínimo de compras previas para que un cliente pueda elegir crédito." },
          ],
        },
        {
          type: "paragraph",
          text: "El cliente verá **¿Cómo quieres pagar?** al hacer su pedido. Si elige crédito, la orden te llega como **Pendiente** con la etiqueta **Solicitó crédito**, y tú decides si la pasas a **A crédito**.",
        },
      ],
    },
  ],
};
