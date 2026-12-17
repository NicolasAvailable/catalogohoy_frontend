import type { Category } from "../types";

export const referidos: Category = {
  slug: "referidos",
  title: "Referidos",
  description:
    "Recomienda Catálogo Hoy con tu link y gana el 15% de cada pago de los clientes que traigas, mientras sigan pagando, en efectivo.",
  icon: "Gift",
  articles: [
    {
      slug: "como-funciona-el-programa",
      title: "Cómo funciona el programa de referidos",
      description:
        "Comparte tu link, tu invitado recibe un descuento y tú ganas dinero en efectivo cuando paga su plan.",
      related: ["donde-esta-mi-link", "como-y-cuando-gano-credito", "en-que-uso-mi-credito"],
      blocks: [
        {
          type: "paragraph",
          text: "El programa de referidos está abierto a todos los que tienen una cuenta en Catálogo Hoy, incluso en el plan gratis. Por cada emprendedor que traigas y que pague su plan, ganas dinero que puedes retirar.",
        },
        {
          type: "heading",
          text: "La idea en pocas palabras",
        },
        {
          type: "list",
          items: [
            "Cada negocio tiene un **código de referido** único y un link compartible.",
            "Tu invitado se registra con tu link (o pega tu código en el registro) y recibe **20% de descuento en su primer pago**.",
            "Cada vez que paga su plan, tú ganas el **15% de ese pago**, mientras siga siendo cliente.",
            "Cada comisión queda disponible a los **30 días** y la retiras en **bolívares por Pago Móvil** (Binance y Zelle llegan pronto).",
          ],
        },
        {
          type: "heading",
          text: "Cuánto puedes ganar",
        },
        {
          type: "list",
          items: [
            "Plan **Pro mensual** ($20): ganas `$3` cada mes (el primer mes `$2.40`, porque tu invitado paga $16 con el descuento).",
            "Plan **Avanzado mensual** ($35): ganas `$5.25` cada mes.",
            "Si traes 10 clientes en Pro que siguen pagando, son unos `$30` al mes.",
          ],
        },
        {
          type: "paragraph",
          text: "Ganas en cada pago del cliente, no solo el primero: renovaciones mensuales, trimestrales o anuales y cambios a un plan mayor. Si deja de pagar, dejas de ganar con él. Hay un tope de `10` clientes nuevos que califican por mes, para evitar abusos.",
        },
        {
          type: "heading",
          text: "Los estados de un referido",
        },
        {
          type: "list",
          items: [
            "**Esperando su primer pago**: se registró con tu link pero todavía no pagó.",
            "**Cliente activo**: ya pagó. Debajo ves cuántos pagos lleva y cuánto tienes retenido de esos pagos.",
            "**No calificó**: no pagó dentro de 60 días o no pasó las reglas anti-fraude.",
          ],
        },
        {
          type: "note",
          variant: "info",
          text: "Por privacidad no mostramos el correo ni el nombre de tus referidos. Solo verás la fecha de registro, el estado y lo que ganaste.",
        },
      ],
    },
    {
      slug: "donde-esta-mi-link",
      title: "Dónde está tu link y cómo compartirlo",
      description:
        "Encuentra tu código y link de referido en el panel Referidos y compártelo con un solo clic.",
      related: ["como-funciona-el-programa", "como-y-cuando-gano-credito"],
      blocks: [
        {
          type: "paragraph",
          text: "Tu link de referido vive dentro del panel de administración, en la sección **Referidos**. Desde ahí lo copias y lo compartes por donde prefieras.",
        },
        {
          type: "steps",
          items: [
            {
              text: "En el menú lateral, entra a **Referidos**.",
              image: "/screenshots/referidos/menu-referidos.png",
              imageAlt: "Menú lateral con la opción Referidos",
            },
            {
              text: "Arriba verás tu enlace listo para compartir.",
              image: "/screenshots/referidos/panel-referidos.png",
              imageAlt: "Panel de referidos con el link compartible",
            },
            {
              text: "Pulsa **Copiar**. El botón cambia a **Copiado ✓** cuando el link queda en tu portapapeles.",
            },
            {
              text: "Pega el link en WhatsApp, Instagram, un correo o donde quieras invitar a otros emprendedores.",
            },
          ],
        },
        {
          type: "paragraph",
          text: "Tu link tiene la forma `https://catalogohoy.com/?ref=TUCODIGO`. Debajo del link también puedes ver tu **código** por separado, por si alguien prefiere registrarse y pegarlo manualmente.",
        },
        {
          type: "note",
          variant: "tip",
          text: "Cuando tu invitado abre el link, su código de referido queda guardado. Al registrarse aparece ya cargado en el campo **Código de referido** del formulario, así no tiene que copiarlo a mano.",
        },
      ],
    },
    {
      slug: "como-y-cuando-gano-credito",
      title: "Cómo y cuándo ganas tu comisión",
      description:
        "Ganas el 15% de cada pago de tu referido. Cada comisión queda disponible 30 días después de ese pago.",
      related: ["como-funciona-el-programa", "en-que-uso-mi-credito"],
      blocks: [
        {
          type: "paragraph",
          text: "No ganas solo porque alguien se registre con tu link. La comisión se genera **cada vez que ese negocio paga su plan**. Si empieza con la prueba gratis, cuenta desde que se le cobra al terminar la prueba.",
        },
        {
          type: "heading",
          text: "El recorrido de tu comisión",
        },
        {
          type: "list",
          items: [
            "Tu invitado se registra con tu link: queda **Esperando su primer pago**.",
            "Tu invitado paga: se calcula tu comisión (15% de lo que pagó) y queda retenida.",
            "A los 30 días esa comisión suma a tu saldo **Disponible para retirar**.",
            "En cada renovación se repite: otro 15%, otra comisión.",
          ],
        },
        {
          type: "heading",
          text: "Reglas anti-fraude",
        },
        {
          type: "paragraph",
          text: "Para que el programa sea justo, revisamos cada referido antes de pagar. Un referido **no califica** si:",
        },
        {
          type: "list",
          items: [
            "Te refieres a ti mismo (el correo o el teléfono del invitado coincide con el tuyo).",
            "Se registra con un correo desechable.",
            "Superaste el tope de 10 referidos que pagan en el mes.",
            "No hace su primer pago dentro de 60 días desde que se registró.",
          ],
        },
        {
          type: "note",
          variant: "warning",
          text: "Si un cliente pide reembolso o detectamos fraude después, podemos anular la comisión de ese pago. Por eso cada comisión queda retenida 30 días antes de poder retirarla.",
        },
      ],
    },
    {
      slug: "en-que-uso-mi-credito",
      title: "Cómo retirar tu dinero",
      description:
        "Retira tu saldo en bolívares por Pago Móvil desde $10, o úsalo para pagar tu plan.",
      related: ["como-y-cuando-gano-credito", "como-funciona-el-programa"],
      blocks: [
        {
          type: "paragraph",
          text: "En el panel **Referidos** ves cuánto tienes **Disponible para retirar**, cuánto está retenido y cuándo se libera.",
        },
        {
          type: "steps",
          items: [
            { text: "Entra a **Referidos** y pulsa **Retirar dinero**." },
            { text: "Por ahora el retiro es por **Pago Móvil**, en bolívares a tasa BCV del día. Binance y Zelle aparecen como *Próximamente*." },
            { text: "Escribe el monto (mínimo `$10`) y los datos para enviarte el pago." },
            { text: "Pulsa **Solicitar retiro**. Pagamos una vez por semana, los **viernes**: lo que pidas hasta el lunes te lo pagamos ese viernes; si lo pides desde el martes, el viernes siguiente. Antes de pedir ves la fecha exacta, y luego la referencia en **Tus retiros**." },
          ],
        },
        {
          type: "heading",
          text: "Usarlo para pagar tu plan",
        },
        {
          type: "paragraph",
          text: "Si prefieres, pulsa **O úsalo para pagar tu plan**: tu saldo pasa a crédito y se descuenta de tu próximo pago. Esta opción no tiene monto mínimo.",
        },
        {
          type: "note",
          variant: "info",
          text: "Si ganaste crédito con el programa anterior ($5 por referido), ese crédito se mantiene para pagar tu plan, pero no se puede retirar en efectivo.",
        },
      ],
    },
  ],
};
