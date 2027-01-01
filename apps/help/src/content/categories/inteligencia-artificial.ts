import type { Category } from "../types";

export const inteligenciaArtificial: Category = {
  slug: "inteligencia-artificial",
  title: "Inteligencia artificial",
  description:
    "Créditos de IA para generar fotos y textos de productos, quitar fondos, transcribir notas de voz y gestionar tu tienda por WhatsApp con el asistente.",
  icon: "Sparkles",
  articles: [
    {
      slug: "creditos-de-ia",
      title: "Qué son los créditos de IA",
      description: "Cuántos trae tu plan, en qué se gastan y cómo comprar más.",
      related: ["fotos-y-textos-con-ia", "asistente-whatsapp"],
      blocks: [
        {
          type: "paragraph",
          text: "Las funciones de IA usan **créditos**. Tu saldo aparece arriba en el panel (✨ N créditos). Cada mes se recargan según tu plan: Gratis 40, Básico 200, Pro 350, Avanzado 500 y Enterprise 2.000.",
        },
        {
          type: "list",
          items: [
            "Generar o editar una imagen: 5 créditos.",
            "Quitar el fondo de una foto: 1 crédito.",
            "Mejorar, alargar o acortar una descripción: 1 crédito.",
            "Transcribir una nota de voz en Chat: 1 crédito.",
            "Asistente WhatsApp: según lo que pidas (una pregunta corta, alrededor de 1 crédito).",
          ],
        },
        {
          type: "paragraph",
          text: "Si se te acaban, presiona **Comprar** en el chip de créditos y elige un paquete. Los créditos comprados no vencen y se usan después de los del mes.",
        },
        {
          type: "note",
          variant: "info",
          text: "Los créditos son de tu cuenta, no de cada catálogo: si tienes varios catálogos, comparten el mismo saldo.",
        },
      ],
    },
    {
      slug: "fotos-y-textos-con-ia",
      title: "Fotos y descripciones de productos con IA",
      description: "Genera imágenes, quita fondos y mejora textos desde el formulario del producto.",
      related: ["creditos-de-ia"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "Abre un producto en **Productos** (nuevo o existente)." },
            { text: "En las fotos: usa **Generar imagen** (eliges proporción y estilo), **Editar** una imagen con una instrucción (\"fondo blanco\") o **Quitar fondo**." },
            { text: "En la descripción: elige **Mejorar**, **Alargar** o **Acortar**." },
          ],
        },
        {
          type: "note",
          variant: "tip",
          text: "El borrador a mano (dibujar sobre la imagen) no gasta créditos.",
        },
      ],
    },
    {
      slug: "asistente-whatsapp",
      title: "Asistente WhatsApp: gestiona tu tienda conversando",
      description: "Pregunta por tus ventas o crea productos escribiéndole por WhatsApp.",
      related: ["creditos-de-ia", "agente-ia-en-chats"],
      blocks: [
        {
          type: "paragraph",
          text: "El **Asistente WhatsApp** (beta) te deja manejar tu tienda desde tu WhatsApp de siempre, sin instalar nada: pregúntale cuánto vendiste, pídele que cree o edite un producto (con foto), que ajuste precios, que te muestre tus órdenes o que registre una factura de proveedor. Te responde con los links al producto en tu catálogo y en el panel.",
        },
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Asistente WhatsApp**." },
            { text: "Conecta tu número con el código de un solo uso que te mostramos. No necesitas WhatsApp Business ni cambiar de número." },
            { text: "Escríbele con tus palabras. En esa misma pantalla ves las conversaciones y los créditos que usó." },
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Solo responde a los números que conectas y solo habla de tu tienda. Los miembros del equipo necesitan permiso del dueño para conectar su número.",
        },
      ],
    },
  ],
};
