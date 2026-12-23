import type { Category } from "../types";

export const vendedores: Category = {
  slug: "vendedores",
  title: "Vendedores con comisión",
  description:
    "Dale a cada vendedor su propio link del catálogo, recibe sus pedidos en su WhatsApp y calcula sus comisiones por mes.",
  icon: "Handshake",
  articles: [
    {
      slug: "que-son-los-vendedores",
      title: "Qué son los vendedores con comisión",
      description: "Cada vendedor comparte tu mismo catálogo con su propio link.",
      related: ["crear-vendedor", "comisiones"],
      blocks: [
        {
          type: "paragraph",
          text: "Un **vendedor** es una persona que vende por ti (no necesita entrar al panel). Tiene un link propio de tu catálogo, por ejemplo `tutienda.catalogohoy.com/v/maria`. Es el mismo catálogo con un aviso de quién atiende, y los pedidos que entran por ese link le llegan a **su WhatsApp** y quedan a su nombre.",
        },
        {
          type: "paragraph",
          text: "Si el cliente vuelve dentro de los 30 días siguientes, la venta sigue siendo de ese vendedor.",
        },
        {
          type: "note",
          variant: "info",
          text: "El plan **Pro** incluye hasta 3 vendedores y el **Avanzado** hasta 10.",
        },
      ],
    },
    {
      slug: "crear-vendedor",
      title: "Crear un vendedor y compartir su link",
      description: "Alta del vendedor, su WhatsApp y su porcentaje de comisión.",
      related: ["que-son-los-vendedores", "comisiones"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Vendedores**." },
            { text: "Crea el vendedor con su nombre, su WhatsApp y su **% de comisión**." },
            { text: "Copia su link y compártelo con él para que lo use en sus redes y chats." },
          ],
        },
        {
          type: "paragraph",
          text: "En una orden manual también puedes elegir el vendedor en la tarjeta **Vendedor**.",
        },
      ],
    },
    {
      slug: "comisiones",
      title: "Calcular y pagar comisiones",
      description: "El reporte mensual de comisiones por vendedor.",
      related: ["crear-vendedor"],
      blocks: [
        {
          type: "paragraph",
          text: "La comisión se calcula sobre las órdenes **Completadas** del vendedor (el total sin el envío). Las órdenes pendientes o a crédito se muestran aparte y las canceladas no cuentan.",
        },
        {
          type: "paragraph",
          text: "En **Vendedores** ves cuánto le toca a cada uno por mes y puedes **Marcar pagada** la comisión cuando se la pagues.",
        },
      ],
    },
  ],
};
