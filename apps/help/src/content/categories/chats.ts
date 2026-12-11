import type { Category } from "../types";

export const chats: Category = {
  slug: "chats",
  title: "Chats (CRM)",
  description:
    "Responde los mensajes de WhatsApp, Instagram, TikTok y Messenger desde una sola bandeja, con notas internas, asignación al equipo, estados y respuestas rápidas.",
  icon: "MessagesSquare",
  articles: [
    {
      slug: "que-es-el-crm-de-chats",
      title: "Qué es el CRM de chats",
      description:
        "Una sola bandeja para atender a tus clientes de WhatsApp, Instagram, TikTok y Messenger sin saltar de una app a otra.",
      related: ["conectar-canales", "organizar-conversaciones", "respuestas-rapidas-y-plantillas"],
      blocks: [
        {
          type: "paragraph",
          text: "El **CRM de chats** es la sección **Chat** del panel. Ahí te llegan los mensajes de todos tus canales en una sola lista: **WhatsApp Business**, **Instagram**, **TikTok** y **Messenger** (Facebook). Respondes desde la computadora o el teléfono y todo tu equipo ve la misma conversación.",
        },
        {
          type: "list",
          items: [
            "**Una bandeja para todo:** cada chat muestra el ícono de su canal, el último mensaje y si tiene mensajes sin leer.",
            "**Ficha del cliente:** al lado de cada conversación ves el nombre, el teléfono o usuario, sus órdenes y la multimedia que te envió.",
            "**Trabajo en equipo:** asigna cada chat a una persona, deja notas internas que el cliente no ve y usa estados para saber en qué va cada conversación.",
            "**Notas de voz:** puedes escucharlas y convertirlas en texto con IA (usa créditos de IA).",
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "El CRM de chats está incluido en el plan **Avanzado**. Si tienes otro plan, al entrar a **Chat** verás la opción de mejorar tu plan.",
        },
      ],
    },
    {
      slug: "conectar-canales",
      title: "Conectar WhatsApp, Instagram, TikTok o Messenger",
      description: "Cómo vincular tus cuentas para recibir sus mensajes en la bandeja de Chat.",
      related: ["que-es-el-crm-de-chats", "organizar-conversaciones"],
      blocks: [
        {
          type: "steps",
          items: [
            { text: "En el menú lateral entra a **Chat**." },
            { text: "Presiona **Conectar** (arriba de la lista de chats) o **Conectar canales**." },
            {
              text: "Elige el canal: **WhatsApp Business** (tu número de empresa), **Instagram** (cuenta profesional), **TikTok** (cuenta de empresa) o **Messenger** (tu página de Facebook).",
            },
            { text: "Sigue los pasos para iniciar sesión y dar permiso. Al terminar, los mensajes nuevos empiezan a llegar a tu bandeja." },
          ],
        },
        {
          type: "note",
          variant: "tip",
          text: "Para WhatsApp necesitas un número de **WhatsApp Business** que puedas verificar con un código. Si tienes dudas con tu número, escríbenos antes de conectarlo.",
        },
        {
          type: "paragraph",
          text: "Si un canal queda **desvinculado** (por ejemplo, cambiaste la contraseña de Instagram), puedes leer las conversaciones pero no responder hasta que lo vuelvas a conectar con **Volver a conectar**.",
        },
      ],
    },
    {
      slug: "organizar-conversaciones",
      title: "Organizar conversaciones: estados, asignación y notas internas",
      description: "Herramientas para que tu equipo no pierda ningún cliente.",
      related: ["que-es-el-crm-de-chats", "respuestas-rapidas-y-plantillas"],
      blocks: [
        {
          type: "list",
          items: [
            "**Estado:** en la ficha del cliente elige en qué etapa va (los estados los creas tú en la configuración del CRM, por ejemplo Nuevo, Cotizando o Vendido). Te sirve como embudo de ventas.",
            "**Asignado a:** elige qué persona del equipo atiende ese chat.",
            "**Notas internas:** escribe en la ficha o usa la pestaña **Susurro** en el cuadro de mensaje. Solo tu equipo las ve; nunca le llegan al cliente.",
            "**Guardar cliente:** guarda el contacto en tu lista de **Clientes** con su nombre y datos.",
            "**Nueva conversación:** escríbele a un número nuevo desde **Chat**. Si pasaron más de 24 horas desde su último mensaje, WhatsApp exige usar una plantilla aprobada.",
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Si un mensaje sale como **No entregado**, WhatsApp no lo pudo entregar (por ejemplo, el número no tiene WhatsApp o no puede recibir mensajes en ese momento).",
        },
      ],
    },
    {
      slug: "respuestas-rapidas-y-plantillas",
      title: "Respuestas rápidas y plantillas de WhatsApp",
      description: "Responde en un clic y escribe a clientes fuera de la ventana de 24 horas.",
      related: ["organizar-conversaciones", "conectar-canales"],
      blocks: [
        {
          type: "heading",
          text: "Respuestas rápidas",
        },
        {
          type: "paragraph",
          text: "Crea atajos para los mensajes que más repites (por ejemplo `/saludo` o `/pagos`). En el cuadro de mensaje presiona el botón del rayo ⚡ o escribe `/` para elegir una. Funcionan en todos los canales.",
        },
        {
          type: "heading",
          text: "Plantillas de WhatsApp",
        },
        {
          type: "paragraph",
          text: "WhatsApp solo permite mensajes libres dentro de las 24 horas siguientes al último mensaje del cliente. Para escribirle después, o para iniciar una conversación, necesitas una **plantilla** aprobada por Meta.",
        },
        {
          type: "steps",
          items: [
            { text: "En **Chat**, abre el menú ⋮ y entra a **Plantillas de mensajes**." },
            { text: "Usa una de las **Plantillas sugeridas** o presiona **Crear plantilla** y escribe el encabezado, el cuerpo y el pie de página." },
            { text: "Si usas variables (como el nombre del cliente), agrega un ejemplo de cada una: Meta lo pide para aprobarla." },
            { text: "Revisa el estado en **Mis plantillas**. Cuando esté aprobada, la puedes usar al iniciar un chat." },
          ],
        },
      ],
    },
    {
      slug: "agente-ia-en-chats",
      title: "Agente de IA para responder a tus clientes",
      description: "Un asistente que contesta por ti en la bandeja de Chat. Está en beta.",
      related: ["que-es-el-crm-de-chats", "creditos-de-ia"],
      blocks: [
        {
          type: "paragraph",
          text: "Estamos probando un **agente de IA** que responde a tus clientes en la bandeja de Chat: contesta preguntas sobre tus productos, precios, envíos y pedidos con la información de tu tienda, y le pasa la conversación a tu equipo cuando hace falta (por ejemplo, si el cliente pide hablar con una persona o envía un comprobante).",
        },
        {
          type: "list",
          items: [
            "Le das nombre, personalidad y el largo de sus respuestas.",
            "Le agregas información de tu negocio en su **Biblioteca**.",
            "En cada chat puedes apagarlo con el interruptor **Agente** y responder tú. Mientras escribes, el agente espera.",
            "Cada respuesta usa créditos de IA.",
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "El agente de IA está en **beta** y todavía no está abierto a todas las tiendas. Estará disponible en los planes **Avanzado** y **Enterprise**.",
        },
      ],
    },
  ],
};
