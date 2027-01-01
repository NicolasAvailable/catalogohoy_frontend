import type { Category } from "../types";

export const gastos: Category = {
  slug: "gastos",
  title: "Gastos y facturas",
  description:
    "Registra facturas de proveedores, compras y otros gastos, con abonos, fechas de vencimiento y avisos para que no se te pase ningún pago.",
  icon: "Receipt",
  articles: [
    {
      slug: "registrar-gasto",
      title: "Registrar un gasto o una factura",
      description: "Carga facturas de proveedores con su foto o PDF.",
      related: ["estados-y-abonos", "avisos-de-vencimiento"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Gastos y facturas**." },
            { text: "Presiona para agregar un gasto y completa proveedor, monto, moneda, categoría, estado (pagado o por pagar) y fecha." },
            { text: "Opcional: fecha de vencimiento, notas y hasta 10 adjuntos (fotos, PDF, Excel, Word o XML)." },
            { text: "Guarda." },
          ],
        },
        {
          type: "paragraph",
          text: "La vista por mes te muestra cuánto gastaste, cuánto pagaste y cuánto te falta por pagar, además del gasto por categoría y por día.",
        },
      ],
    },
    {
      slug: "estados-y-abonos",
      title: "Estados propios y abonos",
      description: "Lleva pagos parciales y crea tus propios estados.",
      related: ["registrar-gasto"],
      blocks: [
        {
          type: "paragraph",
          text: "Si pagas una factura por partes, registra cada **abono**: el sistema calcula lo que falta. Con el botón **Estados** puedes crear estados propios (por ejemplo, \"A crédito con proveedor\") que se comportan como Por pagar o Pagada.",
        },
      ],
    },
    {
      slug: "avisos-de-vencimiento",
      title: "Avisos de facturas por vencer",
      description: "Te avisamos por email y WhatsApp antes de que venza un pago.",
      related: ["registrar-gasto"],
      blocks: [
        {
          type: "paragraph",
          text: "Si una factura por pagar vence en 2 días o menos, o ya venció, te llega un aviso por email y por WhatsApp. Puedes apagarlo en **Mi perfil → Notificaciones**.",
        },
      ],
    },
  ],
};
