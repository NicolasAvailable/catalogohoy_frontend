import type { Category } from "../types";

export const puntoDeVenta: Category = {
  slug: "punto-de-venta",
  title: "Punto de Venta",
  description:
    "Cobra en tu local con una caja registradora conectada a tu inventario: tickets, impresora térmica, ventas sin internet y devoluciones.",
  icon: "Store",
  articles: [
    {
      slug: "que-es-el-punto-de-venta",
      title: "Qué es el Punto de Venta",
      description: "La caja registradora de Catálogo Hoy para ventas presenciales.",
      related: ["cobrar-una-venta", "ticket-e-impresora", "devoluciones-y-ventas"],
      blocks: [
        {
          type: "paragraph",
          text: "El **Punto de Venta** es una caja registradora en pantalla completa para vender en tu tienda física. Usa los mismos productos, precios, tallas, variantes y stock de tu catálogo, así que el inventario queda al día con lo que vendes online y en el local.",
        },
        {
          type: "list",
          items: [
            "Busca productos o escanéalos, agrégalos al carrito y cobra.",
            "Acepta varios medios de pago, incluso dividir el pago en dos métodos.",
            "Imprime tickets en impresora térmica (58 u 80 mm) o en media carta o carta.",
            "Sigue vendiendo si se va el internet: las ventas se guardan y se sincronizan cuando vuelve la conexión.",
            "Cada venta queda registrada como orden completada en **Órdenes**.",
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "El Punto de Venta está incluido en los planes **Avanzado** y **Enterprise** y se usa desde la versión web.",
        },
      ],
    },
    {
      slug: "cobrar-una-venta",
      title: "Cobrar una venta",
      description: "Pasos para registrar una venta en caja.",
      related: ["que-es-el-punto-de-venta", "ticket-e-impresora"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Punto de venta**." },
            { text: "Busca los productos y agrégalos. Si tienen talla o variante, elígela." },
            { text: "Opcional: agrega el cliente para que la venta quede a su nombre." },
            { text: "Presiona cobrar, elige el medio de pago (o divide el pago) y confirma." },
            { text: "Imprime o comparte el ticket." },
          ],
        },
      ],
    },
    {
      slug: "ticket-e-impresora",
      title: "Configurar el ticket y la impresora",
      description: "Logo, encabezado, pie, tamaño del recibo e impresora térmica.",
      related: ["cobrar-una-venta"],
      blocks: [
        {
          type: "paragraph",
          text: "En la configuración del Punto de Venta eliges los medios de pago, el encabezado y pie del ticket, el logo y el tamaño del recibo: **58 mm**, **80 mm**, **media carta** o **carta** (estos dos con formato de factura). Si tu catálogo tiene impuesto configurado (por ejemplo IVA), el recibo muestra el desglose.",
        },
        {
          type: "note",
          variant: "tip",
          text: "Las impresoras térmicas USB se conectan directo desde el navegador (Chrome o Edge en computadora).",
        },
      ],
    },
    {
      slug: "devoluciones-y-ventas",
      title: "Historial de ventas y devoluciones",
      description: "Revisa los tickets del día y registra devoluciones.",
      related: ["que-es-el-punto-de-venta"],
      blocks: [
        {
          type: "paragraph",
          text: "En **Ventas** dentro del Punto de Venta ves los tickets agrupados por día con el neto diario. Al abrir uno ves el cliente, los productos y el medio de pago.",
        },
        {
          type: "paragraph",
          text: "Desde un ticket puedes registrar una **devolución** de uno o varios productos. La devolución repone el stock y resta de tus ventas. No puedes devolver más unidades de las que se vendieron.",
        },
      ],
    },
  ],
};
