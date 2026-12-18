import type { Category } from "../types";

export const reportes: Category = {
  slug: "reportes",
  title: "Reportes y métricas",
  description:
    "Mide tus ventas, ganancias, productos y clientes: métricas de órdenes, reportes compartibles, plantillas y analíticas de visitas.",
  icon: "BarChart3",
  articles: [
    {
      slug: "metricas-de-ordenes",
      title: "Métricas de tus ventas",
      description: "Ventas, ganancia, métodos de pago y ventas por producto en Órdenes → Métricas.",
      related: ["crear-reporte", "analiticas-del-catalogo"],
      blocks: [
        {
          type: "paragraph",
          text: "En **Órdenes → Métricas** eliges un período y ves:",
        },
        {
          type: "list",
          items: [
            "Ventas, ticket promedio y **ganancia** (si cargaste el costo de tus productos).",
            "Órdenes por día y por estado, en cantidad o en monto.",
            "**Ingresos por método de pago**.",
            "Top 10 de productos y **ventas por producto**: unidades, clientes que lo compraron y en qué órdenes.",
            "Lo que tienes **A crédito (por cobrar)**.",
          ],
        },
      ],
    },
    {
      slug: "crear-reporte",
      title: "Crear y compartir un reporte",
      description: "Un resumen del período que puedes enviar por link o descargar en Excel.",
      related: ["plantillas-de-reportes", "metricas-de-ordenes"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Reportes** y presiona **Nuevo reporte**." },
            { text: "Elige el período y las métricas: ventas, órdenes, ganancia, productos más vendidos, ventas por producto, clientes nuevos y recurrentes, métodos de pago, envíos, descuentos y más." },
            { text: "Genera el reporte. Queda guardado y lo puedes compartir con un link público o descargar en Excel." },
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Cada plan tiene un número de reportes por mes: Gratis 1, Básico 10, Pro 20 y Avanzado 30. En los planes pagos también te llega cada domingo un resumen semanal por email.",
        },
      ],
    },
    {
      slug: "plantillas-de-reportes",
      title: "Plantillas de reportes",
      description: "Guarda la configuración de un reporte para generarlo de nuevo en un clic.",
      related: ["crear-reporte"],
      blocks: [
        {
          type: "paragraph",
          text: "Al crear un reporte activa **Guardar como plantilla**. La plantilla recuerda las métricas y un período relativo (últimos 7, 30 o 90 días, semana o mes anterior, mes actual). Después solo presionas **Generar ahora**.",
        },
        {
          type: "paragraph",
          text: "También hay plantillas sugeridas: **Ventas por producto**, **Resumen del mes** y **Clientes**.",
        },
      ],
    },
    {
      slug: "analiticas-del-catalogo",
      title: "Analíticas del catálogo",
      description: "Visitas, sesiones y horas de más movimiento en tu catálogo.",
      related: ["metricas-de-ordenes"],
      blocks: [
        {
          type: "paragraph",
          text: "En **Analíticas** ves cuántas personas visitan tu catálogo, cuántas sesiones hubo, desde dónde llegan y a qué horas hay más actividad. Disponible desde el plan **Básico**.",
        },
      ],
    },
  ],
};
