import { createClient } from "jsr:@supabase/supabase-js@2";
import type Anthropic from "npm:@anthropic-ai/sdk@0.132.1";

// =============================================================================
// Motor de herramientas del catálogo (copia de las tools de wa-store-bot).
//
// Lo usa la API pública (`public-api`) para que agentes externos gestionen una
// tienda con las MISMAS reglas que el asistente de WhatsApp (stock, órdenes,
// tasa en Bs, estados propios, gastos…). Toda tool filtra por ctx.link.tenant_id.
//
// Generado copiando wa-store-bot/index.ts (TOOLS + helpers + runTool) el
// 2026-11-05. wa-store-bot todavía tiene su propia copia: si cambias una tool
// allí, replica el cambio aquí (pendiente: que el bot importe este módulo).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const LIST_MAX = 100;
const BULK_MAX = 500;

const digits = (s: string) => (s ?? "").replace(/\D/g, "");
const isWaImage = (url: string) => /\.(jpe?g|png)(\?|$)/i.test(url);

// send_products (fichas por WhatsApp) no existe fuera del bot.
async function sendText(_to: string, _text: string): Promise<string | null> {
  return null;
}
async function sendImage(_to: string, _link: string, _caption?: string): Promise<string | null> {
  return null;
}

export interface Media { url: string; type: "image" | "audio" | "video" | "document"; name?: string }

/** Descripción HTML del panel → texto con formato ligero (*negrita*, _cursiva_). */
export function htmlToWa(html: string): string {
  const entities: Record<string, string> = {
    nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í",
    oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
    Ntilde: "Ñ", uuml: "ü", iexcl: "¡", iquest: "¿", deg: "°", bull: "•", hellip: "…", ndash: "–", mdash: "—",
  };
  const wrap = (mark: string) => (_: string, inner: string) => {
    const t = inner.trim();
    return t ? `${mark}${t}${mark}` : "";
  };
  return (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<(?:strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/(?:strong|b)>/gi, wrap("*"))
    .replace(/<(?:em|i)(?:\s[^>]*)?>([\s\S]*?)<\/(?:em|i)>/gi, wrap("_"))
    .replace(/<(?:s|del|strike)(?:\s[^>]*)?>([\s\S]*?)<\/(?:s|del|strike)>/gi, wrap("~"))
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => entities[name] ?? m)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Marca el mensaje como leído y muestra "escribiendo…" mientras pensamos. */

export interface Link {
  id: number;
  tenant_id: number;
  user_id: number;
  auth_user_id: string;
  phone: string;
  created_at?: string;
  last_used_at?: string | null;
}

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "list_products",
    description:
      "Busca y filtra los productos de la tienda. Todos los filtros son opcionales y se combinan. " +
      "Devuelve total (cuántos cumplen), los productos de esta página (con photos = cantidad de fotos) y next_offset si hay más. " +
      "Úsala también para contar (ej. cuántos no tienen foto) y para encontrar el id antes de editar.",
    input_schema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Texto en nombre, descripción o SKU" },
        category_id: { type: "number" },
        has_photos: { type: "boolean", description: "true = solo con foto, false = solo sin foto" },
        stock: { type: "string", enum: ["in_stock", "out_of_stock", "low", "unlimited"], description: "low = 1 a 5 unidades" },
        hidden: { type: "boolean", description: "true = solo ocultos, false = solo visibles" },
        on_sale: { type: "boolean", description: "true = solo con precio de oferta" },
        min_price: { type: "number" },
        max_price: { type: "number" },
        sort: { type: "string", enum: ["catalog", "newest", "price_asc", "price_desc", "name"] },
        offset: { type: "number" },
        limit: { type: "number", description: `Máximo ${LIST_MAX} (default 50)` },
        include_description: { type: "boolean", description: "true = trae también la descripción de cada producto (para revisar textos de muchos a la vez)" },
      },
    },
  },
  {
    name: "get_product",
    description:
      "Detalle completo de un producto por id (precio, stock, tallas, fotos, categorías). " +
      "Para varios, pasa ids (hasta 20) en UNA llamada en vez de llamarla muchas veces.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, ids: { type: "array", items: { type: "number" } } },
    },
  },
  {
    name: "bulk_edit_products",
    description:
      "Edita MUCHOS productos en una sola llamada (todo se hace en el servidor). Úsala SIEMPRE que el cambio aplique a más de 2 productos " +
      "en vez de update_product uno por uno. Destino: all=true (toda la tienda), product_ids, o los mismos filtros de list_products. " +
      "Cambios de descripción: find + replace_with (reemplaza ese texto exacto), remove_text, append_text (lo agrega al final; si ya está, no lo repite), " +
      "prepend_text, o description (reemplaza la descripción completa). Otros: is_hidden, is_sold_out, price_promotional (0 quita la oferta), " +
      "add_category_ids, remove_category_ids. Para precios usa adjust_prices. " +
      "confirmed=false devuelve una vista previa (cuántos cambian, un ejemplo antes/después y cuáles no contienen el texto); confirmed=true lo aplica. " +
      "Para reemplazar un aviso que ya está en las descripciones, copia el texto EXACTO de una descripción actual (get_product o list_products con include_description) en find.",
    input_schema: {
      type: "object",
      properties: {
        all: { type: "boolean" },
        product_ids: { type: "array", items: { type: "number" } },
        search: { type: "string" },
        category_id: { type: "number" },
        has_photos: { type: "boolean" },
        stock: { type: "string", enum: ["in_stock", "out_of_stock", "low", "unlimited"] },
        hidden: { type: "boolean" },
        on_sale: { type: "boolean" },
        min_price: { type: "number" },
        max_price: { type: "number" },
        find: { type: "string" },
        replace_with: { type: "string" },
        remove_text: { type: "string" },
        append_text: { type: "string" },
        prepend_text: { type: "string" },
        description: { type: "string" },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
        price_promotional: { type: "number" },
        add_category_ids: { type: "array", items: { type: "number" } },
        remove_category_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["confirmed"],
    },
  },
  {
    name: "create_product",
    description:
      "Crea un producto. Fotos: photo_numbers elige cuáles de las fotos pendientes van (Foto 1, Foto 2…); sin photo_numbers " +
      "se le asignan todas, y use_pending_photos=false no le pone ninguna. Para tallas con stock usa sizes [{name, stock}] y no mandes stock. " +
      "Si las opciones tienen precios distintos usa variants (no sizes).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        price: { type: "number", description: "Precio en USD" },
        description: { type: "string" },
        stock: { type: "number", description: "Omitir = stock ilimitado" },
        price_promotional: { type: "number", description: "Precio de oferta (menor al precio)" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", items: { type: "object", properties: { name: { type: "string" }, stock: { type: "number" } } } },
        wholesale_tiers: {
          type: "array",
          description: "Precios al mayor, ej. [{title:'3 piezas', price:15}]. [] los quita.",
          items: { type: "object", properties: { title: { type: "string" }, price: { type: "number" } } },
        },
        use_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        variants: {
          type: "array",
          description: "Variantes con precio propio (ej. medidas o colores que cuestan distinto): [{name:'36 cm', price:650}, {name:'40 cm', price:750}]. " +
            "Reemplaza las variantes actuales; [] las quita. photo_numbers da a la variante su(s) foto(s).",
          items: {
            type: "object",
            properties: {
              name: { type: "string" }, price: { type: "number" }, stock: { type: "number", description: "Omitir = ilimitado" },
              photo_numbers: { type: "array", items: { type: "number" } },
            },
          },
        },
        is_hidden: { type: "boolean" },
      },
      required: ["name", "price"],
    },
  },
  {
    name: "update_product",
    description:
      "Edita un producto (solo los campos enviados). add_pending_photos agrega las fotos pendientes del chat (todas, o solo " +
      "las de photo_numbers); replace_photos=true las usa en lugar de las actuales. category_ids reemplaza las categorías. " +
      "variants reemplaza las variantes (cada una con su precio).",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        name: { type: "string" },
        price: { type: "number" },
        description: { type: "string" },
        stock: { type: "number" },
        price_promotional: { type: "number", description: "0 quita la oferta" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", items: { type: "object", properties: { name: { type: "string" }, stock: { type: "number" } } } },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
        wholesale_tiers: {
          type: "array",
          description: "Precios al mayor, ej. [{title:'3 piezas', price:15}]. [] los quita.",
          items: { type: "object", properties: { title: { type: "string" }, price: { type: "number" } } },
        },
        add_pending_photos: { type: "boolean" },
        replace_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        variants: {
          type: "array",
          description: "Variantes con precio propio (ej. medidas o colores que cuestan distinto): [{name:'36 cm', price:650}, {name:'40 cm', price:750}]. " +
            "Reemplaza las variantes actuales; [] las quita. photo_numbers da a la variante su(s) foto(s).",
          items: {
            type: "object",
            properties: {
              name: { type: "string" }, price: { type: "number" }, stock: { type: "number", description: "Omitir = ilimitado" },
              photo_numbers: { type: "array", items: { type: "number" } },
            },
          },
        },
      },
      required: ["id"],
    },
  },
  {
    name: "discard_photos",
    description:
      "Descarta fotos pendientes del chat que ya no se van a usar (repetidas, equivocadas o que el dueño ya subió por el panel). " +
      "photo_numbers = cuáles; omitir = todas.",
    input_schema: {
      type: "object",
      properties: { photo_numbers: { type: "array", items: { type: "number" } } },
    },
  },
  {
    name: "send_products",
    description:
      "Envía al dueño, por WhatsApp, la ficha de cada producto (fotos + toda su información) como mensajes separados, uno por producto. " +
      "Úsala cuando pida ver productos con sus fotos, \"uno por uno\", \"la ficha\" o \"mándame el producto\". " +
      "El dueño puede responder (citar) cualquiera de esos mensajes para editar ese producto. Máximo 10 por llamada; para más, llama de nuevo con los siguientes.",
    input_schema: {
      type: "object",
      properties: {
        product_ids: { type: "array", items: { type: "number" } },
        max_photos: { type: "number", description: "Fotos por producto (1 a 4, default 4)" },
      },
      required: ["product_ids"],
    },
  },
  {
    name: "delete_product",
    description: "Elimina un producto. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó en el chat.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["id", "confirmed"],
    },
  },
  {
    name: "adjust_prices",
    description:
      "Sube o baja precios en porcentaje (percent=10 sube 10%, -15 baja 15%) para una categoría o una lista de productos. " +
      "Primero llama con confirmed=false para ver cuántos productos afecta, pregunta al dueño, y aplica con confirmed=true.",
    input_schema: {
      type: "object",
      properties: {
        percent: { type: "number" },
        category_id: { type: "number" },
        product_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["percent", "confirmed"],
    },
  },
  {
    name: "list_categories",
    description: "Lista las categorías de la tienda (id, nombre).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_category",
    description: "Crea una categoría nueva.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "list_orders",
    description:
      "Lista órdenes recientes con totales. status: pending | completed | credit | cancelled o el nombre de un estado propio de la tienda " +
      "(cada orden trae status_label, el nombre con que la tienda ve su estado). days = ventana hacia atrás (default 7; 90 si filtras por producto). " +
      "Para \"¿en qué órdenes se vendió X?\" o \"¿cuántas unidades de X vendí?\" filtra por product_id (búscalo antes con list_products) " +
      "o por product_name: devuelve solo las órdenes que llevan ese producto, con las unidades de ese producto en cada una y el total de unidades.",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string" },
        days: { type: "number" },
        search: { type: "string", description: "Nombre o teléfono del cliente" },
        product_id: { type: "number" },
        product_name: { type: "string", description: "Parte del nombre del producto (si no tienes el id)" },
        limit: { type: "number", description: "Máximo 30 (default 10)" },
      },
    },
  },
  {
    name: "get_metrics",
    description:
      "Métricas de ventas de la tienda en un período: total vendido, cantidad de órdenes por estado, ventas por método de pago " +
      "y los productos más vendidos. days = días hacia atrás (default 30; 1 = hoy). source: pos | public | manual (opcional).",
    input_schema: {
      type: "object",
      properties: { days: { type: "number" }, source: { type: "string", enum: ["pos", "public", "manual"] } },
    },
  },
  {
    name: "create_order",
    description:
      "Registra una orden manual (venta por WhatsApp, en tienda, etc.). No le avisa al cliente. " +
      "El precio de cada producto sale del catálogo (oferta si tiene) salvo que mandes price. " +
      "status completed o credit descuenta stock. Devuelve la orden creada con su número.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nombre del cliente" },
        phone: { type: "string" },
        items: {
          type: "array",
          description: "Productos de la orden. Del catálogo: {product_id, quantity, size?, variant?}. Ítem libre (fuera del catálogo): {name, price, quantity}.",
          items: {
            type: "object",
            properties: {
              product_id: { type: "number" },
              quantity: { type: "number" },
              size: { type: "string", description: "Nombre de la talla" },
              variant: { type: "string", description: "Nombre de la variante" },
              name: { type: "string", description: "Solo ítem libre" },
              price: { type: "number", description: "Ítem libre, o para cambiar el precio unitario" },
            },
          },
        },
        status: { type: "string", enum: ["pending", "completed", "credit"], description: "Default pending" },
        payment_method: { type: "string" },
        shipping_fee: { type: "number" },
        comments: { type: "string" },
      },
      required: ["name", "items"],
    },
  },
  {
    name: "update_order",
    description:
      "Edita una orden por su número: datos del cliente, método de pago, envío, comentarios o sus productos " +
      "(items reemplaza la lista completa y recalcula el total). Para cambiar solo el estado usa set_order_status.",
    input_schema: {
      type: "object",
      properties: {
        order_number: { type: "number" },
        name: { type: "string" },
        phone: { type: "string" },
        items: {
          type: "array",
          description: "Productos de la orden. Del catálogo: {product_id, quantity, size?, variant?}. Ítem libre (fuera del catálogo): {name, price, quantity}.",
          items: {
            type: "object",
            properties: {
              product_id: { type: "number" },
              quantity: { type: "number" },
              size: { type: "string", description: "Nombre de la talla" },
              variant: { type: "string", description: "Nombre de la variante" },
              name: { type: "string", description: "Solo ítem libre" },
              price: { type: "number", description: "Ítem libre, o para cambiar el precio unitario" },
            },
          },
        },
        payment_method: { type: "string" },
        shipping_fee: { type: "number" },
        comments: { type: "string" },
      },
      required: ["order_number"],
    },
  },
  {
    name: "set_order_status",
    description:
      "Cambia el estado de una orden: pending (pendiente), completed (pagada/entregada), credit (entregada a crédito, por cobrar), cancelled (cancelada) " +
      "o un estado propio de la tienda por su nombre (ej. \"Despachado\"; ver list_order_statuses). " +
      "Mueve el stock igual que el panel. Si la orden vino del catálogo público, el cliente recibe el aviso por WhatsApp.",
    input_schema: {
      type: "object",
      properties: {
        order_number: { type: "number" },
        status: { type: "string", description: "pending | completed | credit | cancelled, o el nombre/key de un estado propio" },
      },
      required: ["order_number", "status"],
    },
  },
  {
    name: "list_order_statuses",
    description:
      "Estados de orden de la tienda en el orden del tablero: los 4 base (con el nombre que les puso la tienda) y los propios " +
      "(ej. \"Despachado\"). Cada uno dice cómo se comporta: si cuenta como venta, si descuenta stock y si queda pagada.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "manage_order_status",
    description:
      "Crea, edita o elimina estados de orden (son las columnas del tablero de Órdenes). " +
      "create: name y cómo se comporta con counts_as_sale / deducts_stock / paid (escalonados: pagada ⇒ descuenta stock ⇒ cuenta como venta; " +
      "sin flags = como Pendiente: no descuenta stock). Si no te dijeron si descuenta stock, pregunta antes de crearlo. " +
      "update: status (nombre actual) + lo que cambia (name, color, hidden, flags). A los base solo se les cambia nombre, color y si se ocultan " +
      "(Pendiente no se oculta); el comportamiento de un propio con órdenes no se cambia. " +
      "delete: solo estados propios, con confirmed=true después de que el dueño lo confirmó; sus órdenes vuelven a su estado base.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        status: { type: "string", description: "update/delete: nombre o key del estado" },
        name: { type: "string", description: "create: nombre; update: nombre nuevo (máx. 40)" },
        color: { type: "string", description: "Hex #rrggbb o nombre (naranja, verde, azul, rojo, morado, rosado, celeste, turquesa, amarillo, indigo, gris, marrón)" },
        counts_as_sale: { type: "boolean" },
        deducts_stock: { type: "boolean" },
        paid: { type: "boolean" },
        hidden: { type: "boolean", description: "true = no aparece en el tablero ni en los selectores" },
        confirmed: { type: "boolean" },
      },
      required: ["action"],
    },
  },
  {
    name: "delete_order",
    description: "Elimina una orden (si había descontado stock, lo repone). Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó.",
    input_schema: {
      type: "object",
      properties: { order_number: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["order_number", "confirmed"],
    },
  },
  {
    name: "get_order",
    description: "Detalle de una orden por su número (#) o id: cliente, productos, pagos, envío.",
    input_schema: {
      type: "object",
      properties: { order_number: { type: "number" }, id: { type: "number" } },
    },
  },
  {
    name: "get_exchange_rate",
    description:
      "Tasa de cambio de la tienda (Venezuela): la que usa hoy para mostrar precios en Bs (BCV dólar, BCV euro o una tasa propia), " +
      "las tasas BCV del día con su fecha y la tasa propia guardada. Úsala para \"¿cuál es la tasa?\" o para pasar montos de $ a Bs.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "set_exchange_rate",
    description:
      "Cambia la tasa que usa la tienda: type bcv_usd (BCV dólar), bcv_eur (BCV euro) o custom (tasa propia, con custom_rate en Bs por $). " +
      "Si solo da un número (\"pon la tasa en 1000\"), es type custom con ese custom_rate.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["bcv_usd", "bcv_eur", "custom"] },
        custom_rate: { type: "number", description: "Bs por 1 $ (solo con type custom)" },
      },
      required: ["type"],
    },
  },
  {
    name: "get_store_settings",
    description:
      "Toda la configuración de la tienda: nombre, país, descripción, logo, banner, color, si acepta pedidos / está visible, " +
      "vendedores de WhatsApp, mensaje de WhatsApp del pedido, redes sociales, ubicación, zona horaria, idioma, impuesto, " +
      "horario por día, métodos de pago (con sus datos y descuento/recargo), métodos de envío, notificaciones de WhatsApp y moneda. " +
      "Úsala antes de cambiar algo para ver cómo está.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "update_store_settings",
    description:
      "Cambia ajustes generales de la tienda. Manda solo los campos a cambiar. logo_from_photo / banner_from_photo usan la " +
      "primera foto pendiente del chat (o la de logo_photo_number / banner_photo_number). description es texto (se guarda como párrafos). theme_color en hex (#0f402c). " +
      "whatsapp_order_message admite {nombre} {telefono} {productos} {total} {totalBs} {envio} {direccion} {comentarios} {metodoPago} (máx. 1000). " +
      "social_links: solo las redes a cambiar; url vacía la oculta. product_currency / display_currency: código ISO (USD, VES, COP, EUR…).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        logo_from_photo: { type: "boolean" },
        banner_from_photo: { type: "boolean" },
        logo_photo_number: { type: "number" },
        banner_photo_number: { type: "number" },
        remove_banner: { type: "boolean" },
        theme_color: { type: "string" },
        is_accepting_orders: { type: "boolean" },
        is_visible: { type: "boolean" },
        whatsapp_order_message: { type: "string" },
        social_links: {
          type: "object",
          properties: { instagram: { type: "string" }, facebook: { type: "string" }, tiktok: { type: "string" } },
        },
        country_code: { type: "string", description: "ISO 2 letras (VE, CO, MX…)" },
        state: { type: "string" },
        city: { type: "string" },
        timezone: { type: "string", description: "IANA, ej. America/Caracas" },
        default_language: { type: "string", enum: ["es", "en", "pt", "fr"] },
        tax_rate: { type: "number", description: "% de impuesto; 0 lo quita" },
        tax_label: { type: "string" },
        product_currency: { type: "string" },
        display_currency: { type: "string" },
        show_dual_currency: { type: "boolean" },
        notify_weekly_report: { type: "boolean" },
      },
    },
  },
  {
    name: "set_business_hours",
    description:
      "Horario de la tienda. days: [{day 0=domingo…6=sábado, open \"08:00\", close \"20:00\", is_open}]. " +
      "all_days aplica el mismo horario a toda la semana. open_24h=true deja todos los días abierta 24 horas.",
    input_schema: {
      type: "object",
      properties: {
        days: {
          type: "array",
          items: {
            type: "object",
            properties: { day: { type: "number" }, open: { type: "string" }, close: { type: "string" }, is_open: { type: "boolean" } },
            required: ["day"],
          },
        },
        all_days: { type: "object", properties: { open: { type: "string" }, close: { type: "string" } } },
        open_24h: { type: "boolean" },
      },
    },
  },
  {
    name: "set_whatsapp_sellers",
    description:
      "Reemplaza los vendedores de WhatsApp del catálogo (los botones a los que el cliente escribe; máx. 3). " +
      "sellers: [{name, number con código de país, ej. +584141234567}]. Para agregar uno, manda los actuales + el nuevo.",
    input_schema: {
      type: "object",
      properties: {
        sellers: {
          type: "array",
          items: { type: "object", properties: { name: { type: "string" }, number: { type: "string" } }, required: ["name", "number"] },
        },
      },
      required: ["sellers"],
    },
  },
  {
    name: "set_order_notifications",
    description:
      "Notificaciones de WhatsApp de la tienda: order_received = aviso al dueño cuando entra un pedido (a recipient_number y, " +
      "si su plan lo permite, recipient_number_2); order_completed = aviso al cliente cuando su orden se marca pagada. " +
      "Manda solo lo que cambia.",
    input_schema: {
      type: "object",
      properties: {
        order_received: { type: "boolean" },
        order_completed: { type: "boolean" },
        recipient_number: { type: "string" },
        recipient_number_2: { type: "string", description: "vacío lo quita" },
      },
    },
  },
  {
    name: "manage_payment_method",
    description:
      "Métodos de pago del checkout. action: create (name, opcional details/discount), update (id o name), delete (id o name, con confirmación). " +
      "details según el método: transferencia {banco, numeroCuenta, tipoCuenta, titular, documento}; pago móvil {telefono, banco, documento}; " +
      "zelle {email, titular}; binance/paypal {email, titular}; efectivo/tarjeta {instrucciones}; otro {titular, numeroCuenta, instrucciones}. " +
      "adjustment: descuento o recargo al elegir ese método: {type: discount|surcharge|none, mode: percent|fixed, value}.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "number" },
        name: { type: "string" },
        new_name: { type: "string" },
        is_active: { type: "boolean" },
        details: { type: "object", additionalProperties: { type: "string" } },
        adjustment: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["discount", "surcharge", "none"] },
            mode: { type: "string", enum: ["percent", "fixed"] },
            value: { type: "number" },
          },
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_shipping_method",
    description:
      "Métodos de envío del checkout. action: create, update (id o name), delete (id o name). type: pickup (retiro en tienda), " +
      "delivery (delivery local) o shipping (envío nacional). fee en la moneda de la tienda. request_address pide la dirección al cliente.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        name: { type: "string" },
        new_name: { type: "string" },
        type: { type: "string", enum: ["pickup", "delivery", "shipping"] },
        fee: { type: "number" },
        instructions: { type: "string" },
        address: { type: "string" },
        is_active: { type: "boolean" },
        is_default: { type: "boolean" },
        request_address: { type: "boolean" },
      },
      required: ["action"],
    },
  },
  {
    name: "list_customers",
    description:
      "Clientes de la tienda: busca por nombre, apodo o teléfono (query) y devuelve sus datos de contacto, notas, " +
      "cuántas órdenes tiene, cuánto ha comprado y su última compra. Sin query lista los más recientes.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" }, limit: { type: "number", description: "máx. 20, default 10" } },
    },
  },
  {
    name: "list_expenses",
    description:
      "Gastos y facturas de proveedores de la tienda (sección Gastos y facturas): por mes (YYYY-MM, default el actual), " +
      "estado (pending = por pagar, paid = pagada, o el nombre de un estado propio de la tienda como \"A crédito\"), " +
      "búsqueda por proveedor/descripción/nº de factura, o solo las vencidas. Devuelve cada gasto (id, proveedor, monto, " +
      "abonado, falta, moneda, categoría, fechas, estado con su nombre en la tienda, archivos), totales por moneda " +
      "(pagado incluye abonos) y los estados que tiene la tienda.",
    input_schema: {
      type: "object",
      properties: {
        month: { type: "string", description: "YYYY-MM" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio" },
        query: { type: "string" },
        overdue_only: { type: "boolean", description: "solo por pagar con vencimiento pasado (de cualquier mes)" },
      },
    },
  },
  {
    name: "create_expense",
    description:
      "Registra un gasto o factura de proveedor. Si mandó la foto o el PDF de la factura, lee de ahí proveedor, nº, fecha, " +
      "monto y moneda, y adjúntala: attach_pending_photos usa las fotos pendientes del chat; attachment_urls son las URLs " +
      "de PDFs/planillas que vienen en el mensaje ([Adjuntó … url: …]). Categorías: mercancia, servicios, transporte, " +
      "alquiler, sueldos, impuestos, publicidad, otros. Moneda ISO (USD, VES, EUR, COP…), default la de la tienda.",
    input_schema: {
      type: "object",
      properties: {
        supplier: { type: "string" },
        amount: { type: "number" },
        currency: { type: "string" },
        category: { type: "string", enum: ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"] },
        description: { type: "string" },
        invoice_number: { type: "string" },
        issue_date: { type: "string", description: "YYYY-MM-DD, default hoy" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio de la tienda (ej. \"A crédito\"), default paid" },
        paid_amount: { type: "number", description: "total abonado hasta ahora de una factura por pagar (pagos por partes)" },
        due_date: { type: "string", description: "YYYY-MM-DD, solo si está por pagar" },
        notes: { type: "string" },
        attach_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        attachment_urls: { type: "array", items: { type: "string" } },
      },
      required: ["supplier", "amount"],
    },
  },
  {
    name: "update_expense",
    description:
      "Edita un gasto (por su id de list_expenses): manda solo los campos a cambiar. Para marcar como pagada: status paid " +
      "(paid_at = hoy si no se indica). Para un pago parcial usa add_payment (o paid_amount con el total abonado); si con " +
      "eso se completa el monto, queda pagada. attach_pending_photos / attachment_urls agregan archivos.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        supplier: { type: "string" },
        amount: { type: "number" },
        currency: { type: "string" },
        category: { type: "string", enum: ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"] },
        description: { type: "string" },
        invoice_number: { type: "string" },
        issue_date: { type: "string" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio de la tienda (ej. \"A crédito\")" },
        paid_amount: { type: "number", description: "total abonado hasta ahora de una factura por pagar (pagos por partes)" },
        add_payment: { type: "number", description: "suma un abono a lo ya abonado (\"le pagué 200 más a X\")" },
        due_date: { type: "string", description: "YYYY-MM-DD, vacío para quitarla" },
        paid_at: { type: "string" },
        notes: { type: "string" },
        attach_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        attachment_urls: { type: "array", items: { type: "string" } },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_expense",
    description: "Elimina un gasto por su id (solo con confirmación explícita del dueño).",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  // ── Descuentos y cupones (Productos → Descuentos en el panel) ──────────────
  {
    name: "apply_discount",
    description:
      "Descuento masivo con el precio normal tachado (lo mismo que Productos → Descuentos en el panel). " +
      "mode: percent (value = % de descuento, ej. 20), amount (value = monto a restar, ej. 1.5) o clear (quita las ofertas). " +
      "Alcance: todo el catálogo (sin category_ids ni product_ids), unas categorías (category_ids) o unos productos (product_ids). " +
      "Se calcula siempre desde el precio normal (no acumula) y también aplica a las variantes. " +
      "Primero llama con confirmed=false: devuelve cuántos productos cambian y ejemplos; díselo al dueño y aplica con confirmed=true. " +
      "Los productos en oferta salen en la pestaña Ofertas del catálogo (offers_url).",
    input_schema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["percent", "amount", "clear"] },
        value: { type: "number" },
        category_ids: { type: "array", items: { type: "number" } },
        product_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["mode", "confirmed"],
    },
  },
  {
    name: "list_offers",
    description: "Lista los productos que hoy tienen oferta (precio normal tachado), con su precio y precio de oferta, y el link a la pestaña Ofertas del catálogo.",
    input_schema: { type: "object", properties: { limit: { type: "number" } } },
  },
  {
    name: "list_coupons",
    description: "Lista los cupones de descuento de la tienda: código, % o monto, compra mínima, vencimiento, usos y si está activo.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_coupon",
    description:
      "Crea un cupón que el comprador escribe en el checkout del catálogo (o el vendedor en el POS). " +
      "code: 3 a 30 letras, números, - o _ (se guarda en mayúsculas). value_type: percent (value = %, 1 a 100) o fixed (value = monto). " +
      "Opcionales: min_order (compra mínima), min_items (mínimo de artículos), usage_limit (máximo de usos en total), usage_limit_per_customer (usos por cliente, según su teléfono), " +
      "max_discount_total (tope del monto total descontado), applies_to (order = todo el pedido; products + product_ids o categories + category_ids = solo esos productos), " +
      "ends_at (fecha de vencimiento YYYY-MM-DD, vence al final de ese día), name (título que ve el cliente).",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        usage_limit: { type: "number" },
        ends_at: { type: "string" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        usage_limit_per_customer: { type: "number" },
        max_discount_total: { type: "number" },
        name: { type: "string" },
      },
      required: ["code", "value_type", "value"],
    },
  },
  {
    name: "update_coupon",
    description:
      "Edita un cupón por su código: is_active (pausar/activar), value_type, value, min_order, min_items, usage_limit (0 = ilimitado), usage_limit_per_customer (0 = sin límite), " +
      "max_discount_total (0 = sin tope), applies_to (+ product_ids / category_ids), ends_at (YYYY-MM-DD o \"\" para quitar el vencimiento), new_code, name.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string" },
        is_active: { type: "boolean" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        usage_limit: { type: "number" },
        ends_at: { type: "string" },
        new_code: { type: "string" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        usage_limit_per_customer: { type: "number" },
        max_discount_total: { type: "number" },
        name: { type: "string" },
      },
      required: ["code"],
    },
  },
  {
    name: "delete_coupon",
    description: "Elimina un cupón por su código. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó (para dejar de usarlo basta pausarlo con update_coupon is_active=false).",
    input_schema: {
      type: "object",
      properties: { code: { type: "string" }, confirmed: { type: "boolean" } },
      required: ["code", "confirmed"],
    },
  },
  {
    name: "list_discounts",
    description:
      "Lista TODOS los descuentos de la tienda (Productos → Descuentos): cupones (code), descuento por valor del pedido (order_value), " +
      "descuento automático (automatic: pone en oferta los productos mientras está vigente) y entrega gratuita (free_shipping), con su estado, " +
      "a qué aplican, requisitos, usos y fechas.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_discount",
    description:
      "Crea un descuento que no es cupón (para cupones usa create_coupon). type: " +
      "order_value = se descuenta solo en el checkout cuando el pedido llega a min_order y/o min_items (pide al menos uno); " +
      "automatic = pone en oferta (precio normal tachado) todos los productos (applies_to=all) o product_ids / category_ids mientras esté vigente, y los devuelve a su precio al terminar o pausarse; " +
      "free_shipping = el envío sale gratis si el pedido llega a min_order / min_items (sin value). " +
      "value_type percent (value 1-100; automatic 1-99) o fixed (monto). name es el título que ve el cliente. " +
      "Opcionales: starts_at / ends_at (YYYY-MM-DD; empieza al inicio y vence al final de ese día en la zona de la tienda).",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["order_value", "automatic", "free_shipping"] },
        name: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["all", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        starts_at: { type: "string" },
        ends_at: { type: "string" },
      },
      required: ["type", "name"],
    },
  },
  {
    name: "update_discount",
    description:
      "Edita un descuento por su id (de list_discounts): is_active (pausar/activar), name, value_type, value, min_order, min_items, applies_to, product_ids, category_ids, starts_at, ends_at (\"\" quita el vencimiento). " +
      "Un descuento automático actualiza sus ofertas al guardar. Para cupones también sirve update_coupon.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        is_active: { type: "boolean" },
        name: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "all", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        starts_at: { type: "string" },
        ends_at: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_discount",
    description: "Elimina un descuento por su id. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó (para dejar de usarlo basta pausarlo con update_discount is_active=false). Un automático devuelve sus productos al precio normal.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["id", "confirmed"],
    },
  },
];

export interface Ctx {
  link: Link;
  shopUrl: string;
  pendingPhotos: string[];
  /** Fotos pendientes que alguna tool ya usó (salen de pendientes al terminar). */
  usedPhotos: Set<string>;
  /** Fotos que el bot mandó al chat (send_products), para el registro del panel. */
  sentMedia: Media[];
}

const totalStock = (p: { stock: number | null; sizes?: { stock?: number }[]; is_sized?: boolean }) =>
  p.is_sized ? (p.sizes ?? []).reduce((acc, s) => acc + (Number(s.stock) || 0), 0) : p.stock;

/** Productos de la tienda que cumplen los filtros de list_products (todos combinados). */
// deno-lint-ignore no-explicit-any
async function findProducts(tenantId: number, a: Record<string, any>, extraCols = ""): Promise<{ rows: any[] } | { error: string }> {
  const sorts: Record<string, [string, boolean]> = {
    catalog: ["position", true], newest: ["created_at", false], price_asc: ["price", true],
    price_desc: ["price", false], name: ["name", true],
  };
  const [col, asc] = sorts[String(a.sort)] ?? sorts.catalog;
  const cat = Number(a.category_id) || 0;
  let q = admin.from("products")
    .select(`id, name, price, price_promotional, stock, is_sized, sizes, is_hidden, is_sold_out, photos${extraCols ? `, ${extraCols}` : ""}${cat ? ", product_categories!inner(category_id)" : ""}`)
    .eq("tenant_id", tenantId).order(col, { ascending: asc }).limit(2000);
  if (cat) q = q.eq("product_categories.category_id", cat);
  if (a.search?.trim()) q = q.ilike("search_blob", `%${a.search.trim()}%`);
  if (typeof a.hidden === "boolean") q = q.eq("is_hidden", a.hidden);
  if (a.min_price !== undefined) q = q.gte("price", Number(a.min_price));
  if (a.max_price !== undefined) q = q.lte("price", Number(a.max_price));
  const { data, error } = await q;
  if (error) return { error: error.message };
  // deno-lint-ignore no-explicit-any
  let rows = (data ?? []) as any[];
  if (typeof a.has_photos === "boolean") rows = rows.filter((r) => ((r.photos ?? []).length > 0) === a.has_photos);
  if (a.on_sale === true) rows = rows.filter((r) => Number(r.price_promotional) > 0);
  if (a.stock) {
    rows = rows.filter((r) => {
      const s = totalStock(r);
      if (a.stock === "unlimited") return s === null;
      if (a.stock === "out_of_stock") return r.is_sold_out || s === 0;
      if (a.stock === "low") return s !== null && s > 0 && s <= 5;
      return !r.is_sold_out && (s === null || s > 0); // in_stock
    });
  }
  return { rows };
}

/** Links al producto: ficha pública del catálogo y edición en el panel. */
function productLinks(shopUrl: string, id: number) {
  return shopUrl ? { public_url: `${shopUrl}/product/${id}`, admin_url: `${shopUrl}/admin/products/edit/${id}` } : {};
}

/** Deja al producto en `categoryIds` sin borrar los vínculos que se mantienen:
 *  así conservan su orden dentro de cada categoría (`category_position`,
 *  CAT-209). Solo quita los que sobran e inserta los nuevos. */
async function relinkCategories(productId: number, categoryIds: number[]) {
  const wanted = categoryIds.map(Number);
  let del = admin.from("product_categories").delete().eq("product_id", productId);
  if (wanted.length) del = del.not("category_id", "in", `(${wanted.join(",")})`);
  await del;
  if (wanted.length) {
    await admin.from("product_categories").upsert(
      wanted.map((cid, i) => ({ product_id: productId, category_id: cid, position: i })),
      { onConflict: "product_id,category_id", ignoreDuplicates: true },
    );
  }
}

async function ownCategoryIds(tenantId: number, ids: unknown): Promise<number[]> {
  if (!Array.isArray(ids) || !ids.length) return [];
  const { data } = await admin.from("categories").select("id").eq("tenant_id", tenantId).in("id", ids.map(Number));
  return (data ?? []).map((c) => c.id);
}

// ── Órdenes: mismas reglas que el panel (order.service.ts) ──────────────────
// completed y credit ya sacaron la mercancía del inventario; pending y
// cancelled no lo tocan. Cruzar esa frontera descuenta o repone stock.
const deductsStock = (status?: string | null) => status === "completed" || status === "credit";
const ORDER_FIELDS =
  "id, order_number, name, phone, email, status, stage_id, source, products, total_usd, total_bs, payment_method, payments, shipping_method, shipping_address, shipping_fee, discount_amount, comments, created_at";

// ── Estados de orden de la tienda (order_stages, igual que el panel) ─────────
// Los 4 base (con el nombre/color/orden que les puso la tienda) + los propios.
// Un estado propio se comporta como su base_status (stock, métricas, avisos):
// la orden guarda status = base y stage_id = el propio.
const BASE_STATUSES = ["pending", "completed", "credit", "cancelled"];
const BASE_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: "Pendiente", color: "#fb923c" },
  completed: { label: "Completada", color: "#22c55e" },
  credit: { label: "A crédito", color: "#3b82f6" },
  cancelled: { label: "Cancelada", color: "#ef4444" },
};
const STAGE_COLORS = [
  "#fb923c", "#22c55e", "#3b82f6", "#ef4444", "#8b5cf6", "#ec4899",
  "#06b6d4", "#14b8a6", "#eab308", "#6366f1", "#64748b", "#a16207",
];
const COLOR_NAMES: Record<string, string> = {
  naranja: "#fb923c", verde: "#22c55e", azul: "#3b82f6", rojo: "#ef4444", morado: "#8b5cf6", violeta: "#8b5cf6",
  rosado: "#ec4899", rosa: "#ec4899", celeste: "#06b6d4", cian: "#06b6d4", turquesa: "#14b8a6", amarillo: "#eab308",
  indigo: "#6366f1", gris: "#64748b", marron: "#a16207", cafe: "#a16207",
};
/** Otros nombres con los que el dueño llama a los estados base. */
const BASE_ALIASES: Record<string, string> = {
  pendiente: "pending", nueva: "pending", completada: "completed", pagada: "completed", entregada: "completed",
  "a credito": "credit", credito: "credit", "por cobrar": "credit", fiada: "credit", cancelada: "cancelled", anulada: "cancelled",
};

interface StatusDef {
  key: string; label: string; color: string; base_status: string; custom: boolean; hidden: boolean; position: number;
  row_id: string | null;
}

const statusBehavior = (status: string) => ({
  counts_as_sale: status !== "cancelled", deducts_stock: deductsStock(status), paid: status === "completed",
});

/** Comportamiento escalonado como los checks del panel: pagada ⇒ descuenta stock ⇒ cuenta como venta. */
function statusFromFlags(a: Record<string, unknown>): string {
  if (a.paid === true) return "completed";
  if (a.deducts_stock === true) return "credit";
  if (a.counts_as_sale === false) return "cancelled";
  return "pending";
}

async function statusDefs(tenantId: number): Promise<StatusDef[]> {
  const { data } = await admin.from("order_stages")
    .select("id, label, color, base_status, position, is_hidden, system_status").eq("tenant_id", tenantId);
  const rows = data ?? [];
  const defs: StatusDef[] = BASE_STATUSES.map((status, i) => {
    const row = rows.find((r) => r.system_status === status);
    return {
      key: status, label: row?.label ?? BASE_STATUS_META[status].label, color: row?.color ?? BASE_STATUS_META[status].color,
      base_status: status, custom: false, hidden: status === "pending" ? false : !!row?.is_hidden,
      position: row?.position ?? (i === 0 ? -1000 : 1000 + i), row_id: row?.id ?? null,
    };
  });
  for (const r of rows) {
    if (r.system_status) continue;
    defs.push({
      key: r.id, label: r.label, color: r.color, base_status: r.base_status, custom: true, hidden: !!r.is_hidden,
      position: r.position, row_id: r.id,
    });
  }
  return defs.sort((x, y) => x.position - y.position);
}

/** Busca un estado por su clave (pending…/id) o por su nombre (el de la tienda o el de siempre). */
function findStatus(defs: StatusDef[], input: unknown): StatusDef | null {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  const n = normLabel(raw);
  return defs.find((d) => d.key === raw)
    ?? defs.find((d) => normLabel(d.label) === n)
    ?? defs.find((d) => !d.custom && d.key === BASE_ALIASES[n])
    ?? null;
}

/** Nombre con que la tienda ve el estado de una orden. */
function statusLabel(defs: StatusDef[], status: string, stageId?: string | null): string {
  const def = (stageId && defs.find((d) => d.custom && d.key === stageId)) || defs.find((d) => d.key === status);
  return def?.label ?? status;
}

const statusView = (d: StatusDef) => ({
  key: d.key, name: d.label, color: d.color, custom: d.custom, hidden: d.hidden,
  behaves_like: d.base_status, ...statusBehavior(d.base_status),
});

/** Guarda el orden completo de los estados (mismo formato que el editor del panel). */
async function saveStatusOrder(tenantId: number, defs: StatusDef[]) {
  for (const [position, d] of defs.entries()) {
    const row = { label: d.label, color: d.color, base_status: d.base_status, position, is_hidden: d.hidden };
    const { error } = d.row_id
      ? await admin.from("order_stages").update(row).eq("id", d.row_id).eq("tenant_id", tenantId)
      : await admin.from("order_stages").insert({ ...row, tenant_id: tenantId, system_status: d.custom ? null : d.base_status });
    if (error) return error.message;
  }
  return null;
}

// deno-lint-ignore no-explicit-any
async function moveStock(tenantId: number, items: any[], dir: "deduct" | "restore") {
  if (!items?.length) return;
  const payload = items.map((it) => ({
    productId: it.productId, quantity: it.quantity ?? 0, size: it.size ?? null, variantId: it.variantId ?? null,
  }));
  const { error } = await admin.rpc(dir === "deduct" ? "decrement_product_stock" : "increment_product_stock", {
    p_tenant_id: tenantId, p_items: payload,
  });
  if (error) console.error("[wa-store-bot] stock", dir, error.message);
}

/** Tasa activa del tenant si usa doble moneda (Venezuela); 0 si no aplica. */
async function dualRate(tenantId: number): Promise<number> {
  const [{ data: cfg }, { data: t }, { data: rates }] = await Promise.all([
    admin.from("tenant_currency_config").select("show_dual_currency, exchange_rate_type, custom_rate").eq("tenant_id", tenantId).maybeSingle(),
    admin.from("tenants").select("country_code").eq("id", tenantId).maybeSingle(),
    admin.from("exchange_rates").select("bcv_usd, bcv_eur").eq("id", 1).maybeSingle(),
  ]);
  const dual = cfg ? !!cfg.show_dual_currency : t?.country_code === "VE";
  if (!dual) return 0;
  const type = cfg?.exchange_rate_type ?? "bcv_usd";
  const rate = type === "custom" ? cfg?.custom_rate : type === "bcv_eur" ? rates?.bcv_eur : rates?.bcv_usd;
  return Number(rate) || 0;
}

/** Arma los ítems de la orden con el formato del panel a partir de lo que pidió el dueño. */
// deno-lint-ignore no-explicit-any
async function buildOrderItems(tenantId: number, raw: any[]): Promise<{ items?: any[]; error?: string }> {
  const ids = raw.map((r) => Number(r.product_id)).filter(Boolean);
  const { data } = ids.length
    ? await admin.from("products").select("id, name, price, price_promotional, photos, sku, is_sized, sizes, is_variant, variants")
      .eq("tenant_id", tenantId).in("id", ids)
    : { data: [] };
  // deno-lint-ignore no-explicit-any
  const byId = new Map((data ?? []).map((p: any) => [p.id, p]));
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  for (const r of raw) {
    const quantity = Math.max(Number(r.quantity) || 1, 1);
    if (!r.product_id) {
      const name = String(r.name ?? "").trim();
      if (!name) return { error: "Cada ítem necesita product_id o un nombre" };
      const price = Number(r.price) || 0;
      items.push({
        sku: null, name, size: null, photo: null, price, total: price * quantity, addons: null, quantity,
        productId: null, isCustom: true, tierTitle: null, variantId: null, variantName: null,
      });
      continue;
    }
    const p = byId.get(Number(r.product_id));
    if (!p) return { error: `Producto ${r.product_id} no encontrado en esta tienda` };
    // deno-lint-ignore no-explicit-any
    let variant: any = null;
    if (r.variant) {
      const v = String(r.variant).trim().toLowerCase();
      // deno-lint-ignore no-explicit-any
      variant = (p.variants ?? []).find((x: any) => String(x.name ?? "").trim().toLowerCase() === v);
      // deno-lint-ignore no-explicit-any
      if (!variant) return { error: `«${p.name}» no tiene la variante «${r.variant}». Tiene: ${(p.variants ?? []).map((x: any) => x.name).join(", ") || "ninguna"}` };
    } else if (p.is_variant && (p.variants ?? []).length) {
      // deno-lint-ignore no-explicit-any
      return { error: `Indica la variante de «${p.name}»: ${(p.variants ?? []).map((x: any) => x.name).join(", ")}` };
    }
    // deno-lint-ignore no-explicit-any
    const sizes = (variant ? variant.sizes : p.is_sized ? p.sizes : []) as any[] ?? [];
    let size: string | null = null;
    if (r.size) {
      const sz = String(r.size).trim().toLowerCase();
      size = sizes.find((x) => String(x.name ?? "").trim().toLowerCase() === sz)?.name ?? null;
      if (!size) return { error: `«${p.name}» no tiene la talla «${r.size}». Tiene: ${sizes.map((x) => x.name).join(", ") || "ninguna"}` };
    } else if (sizes.length) {
      return { error: `Indica la talla de «${p.name}»: ${sizes.map((x) => x.name).join(", ")}` };
    }
    const catalogPrice = variant
      ? Number(variant.price) || Number(p.price) || 0
      : Number(p.price_promotional) > 0 ? Number(p.price_promotional) : Number(p.price) || 0;
    const price = r.price !== undefined ? Number(r.price) || 0 : catalogPrice;
    items.push({
      sku: (variant?.sku ?? p.sku) || null, name: p.name, size,
      photo: (variant?.photos ?? p.photos ?? [])[0] ?? null,
      price, total: Math.round(price * quantity * 100) / 100, addons: null, quantity,
      productId: p.id, isCustom: false, tierTitle: null,
      variantId: variant?.id ?? null, variantName: variant?.name ?? null,
    });
  }
  return { items };
}

// deno-lint-ignore no-explicit-any
const itemsTotal = (items: any[]) => Math.round(items.reduce((acc, it) => acc + (Number(it.total) || 0), 0) * 100) / 100;

// deno-lint-ignore no-explicit-any
function orderView(o: any, shopUrl: string) {
  return {
    ...o,
    // deno-lint-ignore no-explicit-any
    products: ((o.products ?? []) as any[]).map((p) => ({
      product_id: p.productId ?? null, name: p.name, quantity: p.quantity, price: p.price, total: p.total,
      size: p.size ?? undefined, variant: p.variantName ?? undefined,
    })),
    admin_url: shopUrl ? `${shopUrl}/admin/orders` : undefined,
  };
}

async function findOrder(tenantId: number, a: Record<string, unknown>) {
  let q = admin.from("orders").select(ORDER_FIELDS).eq("tenant_id", tenantId);
  if (a.order_number) q = q.eq("order_number", Number(a.order_number));
  else if (a.id) q = q.eq("id", Number(a.id));
  else return null;
  const { data } = await q.maybeSingle();
  return data;
}

/**
 * Fotos pendientes a usar: las de `nums` (1 = Foto 1 del mensaje) o todas si no
 * se indican. Así cada foto de una ráfaga puede ir a un producto distinto.
 */
function pickPhotos(ctx: Ctx, nums?: unknown): string[] {
  const list = Array.isArray(nums) && nums.length
    ? [...new Set(nums.map(Number))].map((n) => ctx.pendingPhotos[n - 1]).filter((u): u is string => !!u)
    : ctx.pendingPhotos;
  list.forEach((u) => ctx.usedPhotos.add(u));
  return [...list];
}

/** Números de foto fuera de rango (para avisarle al modelo en vez de ignorarlos). */
function badPhotoNumbers(ctx: Ctx, ...groups: unknown[]): number[] {
  const bad: number[] = [];
  for (const g of groups) {
    for (const n of Array.isArray(g) ? g.map(Number) : []) {
      if (!Number.isInteger(n) || n < 1 || n > ctx.pendingPhotos.length) bad.push(n);
    }
  }
  return bad;
}

/** variants [{name, price, stock?, photo_numbers?}] → formato de products.variants (conserva ids por nombre). */
// deno-lint-ignore no-explicit-any
function buildVariants(ctx: Ctx, input: any[], current: any[] = []): Record<string, unknown>[] {
  return input.filter((v) => String(v?.name ?? "").trim()).map((v) => {
    const name = String(v.name).trim();
    const prev = current.find((x) => String(x?.name ?? "").trim().toLowerCase() === name.toLowerCase());
    const photos = Array.isArray(v.photo_numbers) && v.photo_numbers.length ? pickPhotos(ctx, v.photo_numbers) : (prev?.photos ?? []);
    return {
      id: prev?.id ?? crypto.randomUUID(),
      sku: prev?.sku ?? null,
      name,
      price: Number(v.price) || 0,
      originalPrice: prev?.originalPrice ?? 0,
      photos,
      stock: v.stock === undefined || v.stock === null ? (prev?.stock ?? null) : Number(v.stock),
      sizes: prev?.sizes ?? [],
      isHidden: prev?.isHidden ?? false,
    };
  });
}

// deno-lint-ignore no-explicit-any
function productFields(a: Record<string, any>): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (a.name !== undefined) p.name = String(a.name).trim();
  if (a.description !== undefined) p.description = a.description;
  if (a.price !== undefined) p.price = Number(a.price) || 0;
  if (a.price_promotional !== undefined) p.price_promotional = Number(a.price_promotional) > 0 ? Number(a.price_promotional) : null;
  if (a.stock !== undefined) p.stock = a.stock === null ? null : Number(a.stock);
  if (a.is_hidden !== undefined) p.is_hidden = !!a.is_hidden;
  if (a.is_sold_out !== undefined) p.is_sold_out = !!a.is_sold_out;
  if (Array.isArray(a.wholesale_tiers)) {
    // deno-lint-ignore no-explicit-any
    p.wholesale_tiers = a.wholesale_tiers.map((t: any) => ({ title: String(t.title ?? "").trim(), price: Number(t.price) || 0 }));
    p.is_wholesale = a.wholesale_tiers.length > 0;
  }
  if (Array.isArray(a.sizes)) {
    // deno-lint-ignore no-explicit-any
    p.sizes = a.sizes.map((s: any) => ({ name: String(s.name ?? ""), stock: s.stock === undefined ? null : Number(s.stock) }));
    p.is_sized = a.sizes.length > 0;
    if (a.sizes.length) p.stock = null;
  }
  return p;
}

const PRODUCT_DETAIL =
  "id, name, description, price, price_promotional, stock, is_sized, sizes, is_variant, variants, is_wholesale, wholesale_tiers, photos, is_hidden, is_sold_out, sku, product_categories(categories(id, name))";

// deno-lint-ignore no-explicit-any
function productCaption(p: any, shopUrl: string): string {
  const money = (n: unknown) => `$${Number(n) || 0}`;
  const lines = [`*${p.name}*`];
  const promo = Number(p.price_promotional) > 0;
  lines.push(`💲 ${promo ? `${money(p.price_promotional)} (antes ${money(p.price)})` : money(p.price)}`);
  if (p.is_sized && (p.sizes ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`📏 Tallas: ${p.sizes.map((s: any) => `${s.name} (${s.stock ?? "∞"})`).join(", ")}`);
  } else {
    lines.push(`📦 Stock: ${p.is_sold_out ? "agotado" : p.stock === null ? "ilimitado" : p.stock}`);
  }
  if (p.is_variant && (p.variants ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`🎨 Variantes: ${p.variants.map((v: any) => `${v.name}${v.price ? ` ${money(v.price)}` : ""}`).join(", ")}`);
  }
  if (p.is_wholesale && (p.wholesale_tiers ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`🏷️ Al mayor: ${p.wholesale_tiers.map((t: any) => `${String(t.title).trim()} ${money(t.price)}`).join(" · ")}`);
  }
  // deno-lint-ignore no-explicit-any
  const cats = (p.product_categories ?? []).map((pc: any) => pc.categories?.name).filter(Boolean);
  if (cats.length) lines.push(`🗂️ ${cats.join(", ")}`);
  if (p.sku) lines.push(`🔖 SKU: ${p.sku}`);
  if (p.is_hidden) lines.push("🙈 Oculto en el catálogo");
  const desc = htmlToWa(p.description ?? "");
  if (desc) lines.push("", desc.length > 450 ? `${desc.slice(0, 450).trimEnd()}…` : desc);
  if (shopUrl) lines.push("", `🔗 ${shopUrl}/product/${p.id}`);
  lines.push("", "↩️ _Responde a este mensaje para editarlo._");
  return lines.join("\n");
}

// ── Configuración de la tienda (mismas tablas y formatos que el panel) ─────
/** Owner/admin, o miembro del equipo con ese permiso. */
// ── Cupones (tenant_discounts type='code', mismo formato que el panel) ──────
function couponCode(input: unknown): string | null {
  const code = String(input ?? "").replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9_-]{3,30}$/.test(code) ? code : null;
}

// deno-lint-ignore no-explicit-any
function couponState(c: any, now: number): string {
  if (!c.is_active) return "pausado";
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return "vencido";
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return "programado";
  if (c.usage_limit != null && c.usage_count >= c.usage_limit) return "agotado";
  return "activo";
}

/** Campos editables de un cupón. partial = solo los que vienen (update). */
// deno-lint-ignore no-explicit-any
function couponFields(a: Record<string, any>, partial = false, tz = "UTC"): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {};
  if (!partial || a.value_type !== undefined || a.value !== undefined) {
    const type = a.value_type ?? (partial ? undefined : "percent");
    if (type !== undefined) {
      if (!["percent", "fixed"].includes(type)) return { error: "value_type debe ser percent o fixed" };
      out.value_type = type;
    }
    if (a.value !== undefined || !partial) {
      const v = Number(a.value);
      if (!(v > 0)) return { error: "El valor del cupón debe ser mayor a 0" };
      if ((type ?? "percent") === "percent" && v > 100) return { error: "El porcentaje no puede pasar de 100" };
      out.value = v;
    }
  }
  if (a.min_order !== undefined) {
    const m = Number(a.min_order);
    if (!(m >= 0)) return { error: "Compra mínima inválida" };
    out.min_order = m;
  }
  if (a.usage_limit !== undefined) {
    const u = Math.floor(Number(a.usage_limit));
    if (!(u >= 0)) return { error: "Límite de usos inválido" };
    out.usage_limit = u > 0 ? u : null;
  }
  if (a.ends_at !== undefined) {
    const s = String(a.ends_at ?? "").trim();
    if (!s) out.ends_at = null;
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: "ends_at debe ser YYYY-MM-DD" };
      out.ends_at = endOfDayIso(s, tz);
    }
  }
  return out;
}

/** Inicio del día YYYY-MM-DD en la zona de la tienda (ISO). */
function startOfDayIso(day: string, tz: string): string {
  const end = new Date(endOfDayIso(day, tz)).getTime();
  return new Date(end - (24 * 60 * 60 * 1000 - 1000)).toISOString();
}

/** Alcance y límites nuevos (a qué aplica, mínimos, por cliente, tope total). */
// deno-lint-ignore no-explicit-any
function discountScopeFields(a: Record<string, any>, allowed: string[]): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {};
  if (a.min_items !== undefined) {
    const m = Math.floor(Number(a.min_items));
    if (!(m >= 0)) return { error: "Mínimo de artículos inválido" };
    out.min_items = m;
  }
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n > 0) : []);
  if (a.applies_to !== undefined || a.product_ids !== undefined || a.category_ids !== undefined) {
    const to = a.applies_to ?? (a.product_ids !== undefined ? "products" : a.category_ids !== undefined ? "categories" : undefined);
    if (to !== undefined) {
      if (!allowed.includes(to)) return { error: `applies_to debe ser ${allowed.join(", ")}` };
      out.applies_to = to;
      if (to === "products" || to === "categories") {
        const list = ids(to === "products" ? a.product_ids : a.category_ids);
        if (!list.length) return { error: to === "products" ? "Faltan product_ids" : "Faltan category_ids" };
        out.target_ids = list;
      } else out.target_ids = [];
    }
  }
  if (a.usage_limit_per_customer !== undefined) {
    const u = Math.floor(Number(a.usage_limit_per_customer));
    if (!(u >= 0)) return { error: "Límite por cliente inválido" };
    out.usage_limit_per_customer = u > 0 ? u : null;
  }
  if (a.max_discount_total !== undefined) {
    const m = Number(a.max_discount_total);
    if (!(m >= 0)) return { error: "Tope de descuento inválido" };
    out.max_discount_total = m > 0 ? m : null;
  }
  return out;
}

const DISCOUNT_COLS =
  "id, type, name, code, value_type, value, applies_to, target_ids, min_order, min_items, free_shipping, usage_limit, usage_limit_per_customer, max_discount_total, usage_count, starts_at, ends_at, is_active, applied_product_ids";

/** Fin del día (23:59:59) de una fecha YYYY-MM-DD en la zona horaria de la tienda, en ISO UTC. */
function endOfDayIso(date: string, tz: string): string {
  const guess = Date.parse(`${date}T23:59:59Z`);
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
    );
    const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    return new Date(guess - (local - guess)).toISOString();
  } catch {
    return new Date(guess).toISOString();
  }
}

async function hasPerm(userId: number, tenantId: number, module: string, action: string): Promise<boolean> {
  const { data: ut } = await admin.from("users_tenants").select("role")
    .eq("user_id", userId).eq("tenant_id", tenantId).maybeSingle();
  if (ut && ["owner", "admin"].includes(ut.role)) return true;
  const { data: teams } = await admin.from("teams").select("id").eq("tenant_id", tenantId);
  const teamIds = (teams ?? []).map((t) => t.id);
  if (!teamIds.length) return false;
  const { data: members } = await admin.from("team_members").select("id")
    .eq("user_id", userId).eq("status", "accepted").in("team_id", teamIds);
  const memberIds = (members ?? []).map((m) => m.id);
  if (!memberIds.length) return false;
  const { count } = await admin.from("team_member_permissions").select("team_member_id", { count: "exact", head: true })
    .in("team_member_id", memberIds).eq("module", module).eq("action", action);
  return (count ?? 0) > 0;
}

// ── Gastos y facturas (tenant_expenses, mismo formato que el panel) ─────────
const EXPENSE_CATEGORIES = ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"];
const EXPENSE_COLS = "id, supplier, invoice_number, category, description, amount, paid_amount, currency, issue_date, due_date, status, stage_id, paid_at, attachments, notes";
const BASE_EXPENSE_LABELS: Record<string, string> = { pending: "Por pagar", paid: "Pagada" };
type ExpenseStageRow = { id: string; label: string; base_status: string; system_status: string | null; is_hidden: boolean; position: number };

/** Estados de gastos de la tienda: los 2 base (con su nombre personalizado) + los propios. */
async function expenseStages(tenantId: number): Promise<ExpenseStageRow[]> {
  const { data } = await admin.from("expense_stages").select("id, label, base_status, system_status, is_hidden, position")
    .eq("tenant_id", tenantId).order("position");
  return (data ?? []) as ExpenseStageRow[];
}
const normLabel = (t: unknown) => String(t ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** "pending" | "paid" | nombre de un estado (propio o base renombrado) → status + stage_id. */
function resolveExpenseStatus(input: unknown, stages: ExpenseStageRow[]): { status: string; stage_id: string | null } | null {
  const raw = String(input ?? "").trim();
  if (raw === "pending" || raw === "paid") return { status: raw, stage_id: null };
  const n = normLabel(raw);
  const row = stages.find((s) => normLabel(s.label) === n);
  if (row) return { status: row.base_status, stage_id: row.system_status ? null : row.id };
  const base = Object.entries(BASE_EXPENSE_LABELS).find(([, l]) => normLabel(l) === n || normLabel(l).replace(/a$/, "o") === n);
  return base ? { status: base[0], stage_id: null } : null;
}
/** Nombre del estado de un gasto tal como lo ve la tienda. */
function expenseStateLabel(e: { status: string; stage_id?: string | null }, stages: ExpenseStageRow[]): string {
  const own = e.stage_id ? stages.find((s) => s.id === e.stage_id && !s.system_status && s.base_status === e.status) : null;
  if (own) return own.label;
  return stages.find((s) => s.system_status === e.status)?.label ?? BASE_EXPENSE_LABELS[e.status] ?? e.status;
}
const statusNames = (stages: ExpenseStageRow[]) => {
  const names = ["pending", "paid"].map((st) => stages.find((s) => s.system_status === st)?.label ?? BASE_EXPENSE_LABELS[st]);
  return [...names, ...stages.filter((s) => !s.system_status).map((s) => s.label)].join(", ");
};
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Hoy en Caracas (UTC-4), 'YYYY-MM-DD'. */
const caracasToday = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
/** Solo archivos de nuestro CDN (los que el bot guardó desde el chat). */
const CDN_PREFIX = "https://cdn.catalogohoy.com/";

// deno-lint-ignore no-explicit-any
function expenseAttachments(a: Record<string, any>, ctx: Ctx, current: { url: string }[] = []) {
  const out = [...current] as { url: string; name: string; type: string }[];
  const add = (url: string) => {
    if (!url.startsWith(CDN_PREFIX) || out.some((x) => x.url === url)) return;
    const name = decodeURIComponent(url.split("/").pop() ?? "archivo").slice(0, 120);
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const type = ["jpg", "jpeg"].includes(ext) ? "image/jpeg" : ["png", "webp"].includes(ext) ? `image/${ext}`
      : ext === "pdf" ? "application/pdf" : ext === "csv" ? "text/csv"
      : ext === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : ext === "xls" ? "application/vnd.ms-excel" : "application/octet-stream";
    out.push({ url, name, type });
  };
  if ((a.attach_pending_photos || (Array.isArray(a.photo_numbers) && a.photo_numbers.length)) && ctx.pendingPhotos.length) {
    pickPhotos(ctx, a.photo_numbers).forEach(add);
  }
  for (const u of Array.isArray(a.attachment_urls) ? a.attachment_urls : []) add(String(u));
  return out.slice(0, 10);
}

// deno-lint-ignore no-explicit-any
function expenseFields(a: Record<string, any>, stages: ExpenseStageRow[] = []): { patch: Record<string, unknown>; error?: string } {
  const patch: Record<string, unknown> = {};
  if (a.supplier !== undefined) patch.supplier = String(a.supplier).trim().slice(0, 120) || null;
  if (a.amount !== undefined) {
    const n = Math.round(Number(a.amount) * 100) / 100;
    if (!(n >= 0)) return { patch, error: "El monto debe ser un número positivo" };
    patch.amount = n;
  }
  if (a.currency !== undefined) {
    const c = String(a.currency).trim().toUpperCase().replace(/^BS\.?$/, "VES");
    if (!/^[A-Z]{3}$/.test(c)) return { patch, error: "Moneda inválida (usa el código ISO: USD, VES, EUR…)" };
    patch.currency = c;
  }
  if (a.category !== undefined) {
    if (!EXPENSE_CATEGORIES.includes(a.category)) return { patch, error: `Categoría inválida: ${EXPENSE_CATEGORIES.join(", ")}` };
    patch.category = a.category;
  }
  if (a.description !== undefined) patch.description = String(a.description).trim().slice(0, 300) || null;
  if (a.invoice_number !== undefined) patch.invoice_number = String(a.invoice_number).trim().slice(0, 60) || null;
  if (a.notes !== undefined) patch.notes = String(a.notes).trim().slice(0, 1000) || null;
  for (const f of ["issue_date", "due_date", "paid_at"]) {
    if (a[f] === undefined) continue;
    if (a[f] === null || a[f] === "") { if (f !== "issue_date") patch[f] = null; continue; }
    if (!ISO_DAY.test(String(a[f]))) return { patch, error: `${f} debe ser YYYY-MM-DD` };
    patch[f] = String(a[f]);
  }
  if (a.paid_amount !== undefined && a.paid_amount !== null) {
    const n = Math.round(Number(a.paid_amount) * 100) / 100;
    if (!(n >= 0)) return { patch, error: "El abono debe ser un número positivo" };
    patch.paid_amount = n;
  }
  if (a.status !== undefined) {
    const r = resolveExpenseStatus(a.status, stages);
    if (!r) return { patch, error: `Estado inválido. Los estados de la tienda son: ${statusNames(stages)}` };
    patch.status = r.status;
    patch.stage_id = r.stage_id;
    if (r.status === "paid" && a.paid_at === undefined) patch.paid_at = caracasToday();
    if (r.status === "pending") patch.paid_at = null;
  }
  return { patch };
}

async function storeCurrency(tenantId: number): Promise<string> {
  const { data } = await admin.from("tenant_currency_config").select("display_currency").eq("tenant_id", tenantId).maybeSingle();
  return String(data?.display_currency || "USD").toUpperCase();
}

const DAYS_ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const normTime = (t: unknown): string | null => {
  const m = HHMM.exec(String(t ?? "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};
const normPhone = (n: unknown): string => {
  const d = String(n ?? "").replace(/[^\d+]/g, "");
  return d ? (d.startsWith("+") ? d : `+${d}`) : "";
};
const htmlText = (html: string | null) =>
  (html ?? "").replace(/<\/(p|li|h\d)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textToHtml = (t: string) =>
  t.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");

/** Fila de tenant_ecommerce_config (la crea si no existe). */
// deno-lint-ignore no-explicit-any
async function ecommerceConfig(tenantId: number): Promise<any> {
  const { data } = await admin.from("tenant_ecommerce_config").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (data) return data;
  const { data: created } = await admin.from("tenant_ecommerce_config").insert({ tenant_id: tenantId }).select("*").single();
  return created ?? {};
}

// deno-lint-ignore no-explicit-any
async function patchEcommerceConfig(tenantId: number, patch: Record<string, any>): Promise<string | null> {
  await ecommerceConfig(tenantId);
  const { error } = await admin.from("tenant_ecommerce_config")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId);
  return error?.message ?? null;
}

// deno-lint-ignore no-explicit-any
function adjustmentSummary(details: Record<string, any> | null) {
  const d = details ?? {};
  if (!d.__adjustType || d.__adjustType === "none") return null;
  return { type: d.__adjustType, mode: d.__adjustMode === "fixed" ? "fixed" : "percent", value: Number(d.__adjustValue) || 0 };
}

// deno-lint-ignore no-explicit-any
export async function runTool(name: string, a: Record<string, any>, ctx: Ctx): Promise<unknown> {
  const tenantId = ctx.link.tenant_id;
  switch (name) {
    case "list_products": {
      const limit = Math.min(Number(a.limit) || 50, LIST_MAX);
      const offset = Math.max(Number(a.offset) || 0, 0);
      const found = await findProducts(tenantId, a, a.include_description ? "description" : "");
      if ("error" in found) return found;
      const rows = found.rows;
      const page = rows.slice(offset, offset + limit);
      return {
        total: rows.length,
        offset,
        next_offset: offset + limit < rows.length ? offset + limit : null,
        products: page.map((r) => ({
          id: r.id, name: r.name, price: r.price, price_promotional: r.price_promotional,
          stock: totalStock(r), photos: (r.photos ?? []).length, hidden: r.is_hidden, sold_out: r.is_sold_out,
          ...(a.include_description ? { description: htmlToWa(r.description ?? "") } : {}),
        })),
      };
    }
    case "bulk_edit_products": {
      const hasTarget = a.all === true || (Array.isArray(a.product_ids) && a.product_ids.length) ||
        ["search", "category_id", "has_photos", "stock", "hidden", "on_sale", "min_price", "max_price"].some((k) => a[k] !== undefined);
      if (!hasTarget) return { error: "Indica a qué productos: all=true, product_ids o filtros" };
      const found = await findProducts(tenantId, a, "description");
      if ("error" in found) return found;
      let rows = found.rows;
      if (Array.isArray(a.product_ids) && a.product_ids.length) {
        const ids = new Set(a.product_ids.map(Number));
        rows = rows.filter((r) => ids.has(r.id));
      }
      if (rows.length > BULK_MAX) return { error: `Son ${rows.length} productos; máximo ${BULK_MAX} por vez. Usa filtros.` };
      const find = typeof a.find === "string" && a.find.trim() ? a.find.trim() : "";
      const remove = typeof a.remove_text === "string" && a.remove_text.trim() ? a.remove_text.trim() : "";
      const append = typeof a.append_text === "string" && a.append_text.trim() ? a.append_text.trim() : "";
      const prepend = typeof a.prepend_text === "string" && a.prepend_text.trim() ? a.prepend_text.trim() : "";
      const textOps = !!(find || remove || append || prepend || typeof a.description === "string");
      if (find && typeof a.replace_with !== "string") return { error: "Falta replace_with (el texto nuevo)" };
      const flags = productFields({
        ...(a.is_hidden !== undefined ? { is_hidden: a.is_hidden } : {}),
        ...(a.is_sold_out !== undefined ? { is_sold_out: a.is_sold_out } : {}),
        ...(a.price_promotional !== undefined ? { price_promotional: a.price_promotional } : {}),
      });
      const addCats = await ownCategoryIds(tenantId, a.add_category_ids);
      const removeCats = (Array.isArray(a.remove_category_ids) ? a.remove_category_ids : []).map(Number).filter(Boolean);
      if (!textOps && !Object.keys(flags).length && !addCats.length && !removeCats.length) {
        return { error: "No indicaste ningún cambio" };
      }
      // deno-lint-ignore no-explicit-any
      const plan: { r: any; desc?: string; note?: string }[] = [];
      for (const r of rows) {
        if (!textOps) { plan.push({ r }); continue; }
        const raw = String(r.description ?? "");
        // Descripciones del editor web vienen en HTML: si el texto no está tal cual, se trabaja sobre la versión en texto.
        const plain = /<[a-z][^>]*>/i.test(raw) ? htmlToWa(raw) : raw;
        let d = typeof a.description === "string" ? a.description : raw;
        if (find) {
          const base = d.includes(find) ? d : plain.includes(find) ? plain : null;
          if (base === null) { plan.push({ r, note: "no contiene el texto a reemplazar" }); continue; }
          d = base.split(find).join(String(a.replace_with));
        }
        if (remove) {
          const base = d.includes(remove) ? d : plain.includes(remove) ? plain : null;
          if (base !== null) d = base.split(remove).join("").replace(/\n{3,}/g, "\n\n").trim();
        }
        if (append && !d.includes(append)) d = `${d.trimEnd()}${d.trim() ? "\n\n" : ""}${append}`;
        if (prepend && !d.includes(prepend)) d = `${prepend}${d.trim() ? "\n\n" : ""}${d.trimStart()}`;
        plan.push(d === raw ? { r, note: "ya estaba así" } : { r, desc: d });
      }
      const toChange = plan.filter((x) => !textOps || x.desc !== undefined);
      const skipped = plan.filter((x) => textOps && x.desc === undefined)
        .map((x) => ({ id: x.r.id, name: x.r.name, reason: x.note }));
      if (a.confirmed !== true) {
        const ex = toChange.find((x) => x.desc !== undefined);
        return {
          preview: true, matched: rows.length, will_change: toChange.length, skipped: skipped.slice(0, 20),
          ...(ex ? { example: { name: ex.r.name, before: htmlToWa(ex.r.description ?? "").slice(-600), after: ex.desc!.slice(-600) } } : {}),
          next: "Si el dueño ya lo pidió/confirmó, llama de nuevo igual con confirmed=true.",
        };
      }
      let updated = 0;
      const failed: string[] = [];
      for (const x of toChange) {
        const payload = { ...flags, ...(x.desc !== undefined ? { description: x.desc } : {}) };
        if (Object.keys(payload).length) {
          const { error } = await admin.from("products").update(payload).eq("id", x.r.id).eq("tenant_id", tenantId);
          if (error) { failed.push(`${x.r.name}: ${error.message}`); continue; }
        }
        if (addCats.length) {
          const { data: has } = await admin.from("product_categories").select("category_id").eq("product_id", x.r.id);
          const have = new Set((has ?? []).map((c) => c.category_id));
          const missing = addCats.filter((c) => !have.has(c));
          if (missing.length) {
            await admin.from("product_categories").insert(missing.map((category_id) => ({ product_id: x.r.id, category_id, position: have.size })));
          }
        }
        if (removeCats.length) await admin.from("product_categories").delete().eq("product_id", x.r.id).in("category_id", removeCats);
        updated++;
      }
      return {
        updated, skipped: skipped.slice(0, 20), failed: failed.slice(0, 10),
        example_url: toChange[0] ? productLinks(ctx.shopUrl, toChange[0].r.id).public_url : undefined,
      };
    }
    case "get_product": {
      if (Array.isArray(a.ids) && a.ids.length) {
        const { data } = await admin.from("products").select(PRODUCT_DETAIL)
          .eq("tenant_id", tenantId).in("id", a.ids.map(Number).slice(0, 20));
        // deno-lint-ignore no-explicit-any
        return { products: (data ?? []).map((p: any) => ({ ...p, description: htmlToWa(p.description ?? ""), total_stock: totalStock(p) })) };
      }
      const { data } = await admin.from("products")
        .select(PRODUCT_DETAIL)
        .eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
      if (!data) return { error: "Producto no encontrado en esta tienda" };
      return { ...data, description: htmlToWa(data.description ?? ""), total_stock: totalStock(data) };
    }
    case "create_product": {
      if (!String(a.name ?? "").trim()) return { error: "Falta el nombre" };
      const { data: maxRow } = await admin.from("products").select("position").eq("tenant_id", tenantId)
        .order("position", { ascending: false }).limit(1).maybeSingle();
      const bad = badPhotoNumbers(ctx, a.photo_numbers, ...(Array.isArray(a.variants) ? a.variants.map((v: { photo_numbers?: unknown }) => v?.photo_numbers) : []));
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      // Si solo las variantes traen fotos, el producto lleva esas mismas (no todas las pendientes).
      const variantNums = (Array.isArray(a.variants) ? a.variants : []).flatMap((v: { photo_numbers?: unknown }) =>
        Array.isArray(v?.photo_numbers) ? v.photo_numbers : []);
      const photoNums = Array.isArray(a.photo_numbers) && a.photo_numbers.length ? a.photo_numbers : variantNums;
      const photos = a.use_pending_photos === false ? [] : pickPhotos(ctx, photoNums);
      const variantFields = Array.isArray(a.variants)
        ? { variants: buildVariants(ctx, a.variants), is_variant: a.variants.length > 0 }
        : {};
      const payload = {
        ...productFields(a),
        ...variantFields,
        price: Number(a.price) || 0,
        photos,
        tenant_id: tenantId,
        auth_user_id: ctx.link.auth_user_id,
        position: (Number(maxRow?.position) || 0) + 1,
      };
      const { data, error } = await admin.from("products").insert(payload).select("id, name, price, stock, photos").single();
      if (error) return { error: error.message };
      const cats = await ownCategoryIds(tenantId, a.category_ids);
      if (cats.length) await relinkCategories(data.id, cats);
      return { created: true, product: { ...data, photos: data.photos?.length ?? 0 }, ...productLinks(ctx.shopUrl, data.id) };
    }
    case "update_product": {
      const { data: current } = await admin.from("products").select("id, photos, variants")
        .eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
      if (!current) return { error: "Producto no encontrado en esta tienda" };
      const bad = badPhotoNumbers(ctx, a.photo_numbers, ...(Array.isArray(a.variants) ? a.variants.map((v: { photo_numbers?: unknown }) => v?.photo_numbers) : []));
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      const payload = productFields(a);
      const wantsPhotos = a.add_pending_photos || a.replace_photos || (Array.isArray(a.photo_numbers) && a.photo_numbers.length);
      if (wantsPhotos && ctx.pendingPhotos.length) {
        const picked = pickPhotos(ctx, a.photo_numbers);
        payload.photos = a.replace_photos ? picked : [...(current.photos ?? []), ...picked.filter((u) => !(current.photos ?? []).includes(u))];
      }
      if (Array.isArray(a.variants)) {
        payload.variants = buildVariants(ctx, a.variants, current.variants ?? []);
        payload.is_variant = a.variants.length > 0;
      }
      if (Object.keys(payload).length) {
        const { error } = await admin.from("products").update(payload).eq("id", current.id).eq("tenant_id", tenantId);
        if (error) return { error: error.message };
      }
      if (Array.isArray(a.category_ids)) await relinkCategories(current.id, await ownCategoryIds(tenantId, a.category_ids));
      return { updated: true, id: current.id, changed: Object.keys(payload), ...productLinks(ctx.shopUrl, current.id) };
    }
    case "discard_photos": {
      const bad = badPhotoNumbers(ctx, a.photo_numbers);
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      const gone = pickPhotos(ctx, a.photo_numbers);
      return { discarded: gone.length, left: ctx.pendingPhotos.length - ctx.usedPhotos.size };
    }
    case "send_products": {
      const ids = (Array.isArray(a.product_ids) ? a.product_ids : []).map(Number).filter(Boolean).slice(0, 10);
      if (!ids.length) return { error: "Indica los productos" };
      const maxPhotos = Math.min(Math.max(Number(a.max_photos) || 4, 1), 4);
      const { data } = await admin.from("products").select(PRODUCT_DETAIL).eq("tenant_id", tenantId).in("id", ids);
      // deno-lint-ignore no-explicit-any
      const byId = new Map((data ?? []).map((p: any) => [p.id, p]));
      const phone = ctx.link.phone;
      let sent = 0;
      for (const id of ids) {
        const p = byId.get(id);
        if (!p) continue;
        const caption = productCaption(p, ctx.shopUrl);
        const photos = ((p.photos ?? []) as string[]).filter(isWaImage).slice(0, maxPhotos);
        const wamids: (string | null)[] = [];
        // Fotos seguidas (WhatsApp las agrupa en álbum desde 4) y la ficha en la última: así queda abajo, fácil de responder.
        for (const url of photos) ctx.sentMedia.push({ url, type: "image" });
        for (const url of photos.slice(1)) wamids.push(await sendImage(phone, url));
        const main = photos[0] ? await sendImage(phone, photos[0], caption) : null;
        wamids.push(main ?? await sendText(phone, caption));
        const refs = wamids.filter(Boolean).map((wamid) => ({ wamid, phone, tenant_id: tenantId, product_id: p.id }));
        if (refs.length) await admin.from("wa_bot_msg_refs").upsert(refs, { onConflict: "wamid" });
        sent++;
      }
      return { sent, not_found: ids.length - sent };
    }
    case "delete_product": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar." };
      const { error, count } = await admin.from("products").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("id", Number(a.id));
      if (error) return { error: error.message };
      return { deleted: count ?? 0 };
    }
    case "adjust_prices": {
      const percent = Number(a.percent);
      if (!percent || Math.abs(percent) > 90) return { error: "Porcentaje inválido" };
      let ids: number[] = [];
      if (Array.isArray(a.product_ids) && a.product_ids.length) {
        ids = a.product_ids.map(Number);
      } else if (a.category_id) {
        const { data } = await admin.from("product_categories").select("product_id").eq("category_id", Number(a.category_id));
        ids = (data ?? []).map((r) => r.product_id);
      } else {
        return { error: "Indica una categoría o productos" };
      }
      const { data: rows } = await admin.from("products").select("id, name, price, price_promotional")
        .eq("tenant_id", tenantId).in("id", ids.length ? ids : [0]);
      const list = rows ?? [];
      const factor = 1 + percent / 100;
      const round = (n: number) => Math.round(n * factor * 100) / 100;
      if (a.confirmed !== true) {
        return {
          preview: true, affected: list.length,
          sample: list.slice(0, 5).map((r) => ({ name: r.name, from: r.price, to: round(Number(r.price)) })),
        };
      }
      for (const r of list) {
        await admin.from("products").update({
          price: round(Number(r.price)),
          ...(r.price_promotional ? { price_promotional: round(Number(r.price_promotional)) } : {}),
        }).eq("id", r.id).eq("tenant_id", tenantId);
      }
      return { updated: list.length };
    }
    // ── Descuentos y cupones ───────────────────────────────────────────────
    case "apply_discount": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar productos." };
      const mode = String(a.mode ?? "");
      if (!["percent", "amount", "clear"].includes(mode)) return { error: "mode debe ser percent, amount o clear" };
      const value = mode === "clear" ? 0 : Number(a.value);
      if (mode === "percent" && !(value > 0 && value < 100)) return { error: "El porcentaje debe estar entre 1 y 99" };
      if (mode === "amount" && !(value > 0)) return { error: "El monto debe ser mayor a 0" };
      const categoryIds = Array.isArray(a.category_ids) && a.category_ids.length ? await ownCategoryIds(tenantId, a.category_ids) : null;
      if (Array.isArray(a.category_ids) && a.category_ids.length && !categoryIds?.length) return { error: "Esas categorías no son de esta tienda" };
      const productIds = Array.isArray(a.product_ids) && a.product_ids.length ? a.product_ids.map(Number).filter((n: number) => n > 0) : null;
      const { data, error } = await admin.rpc("apply_product_offer", {
        p_tenant_id: tenantId,
        p_category_ids: categoryIds,
        p_mode: mode,
        p_value: value,
        p_dry_run: a.confirmed !== true,
        p_product_ids: productIds,
      });
      if (error) return { error: error.message };
      const offersUrl = ctx.shopUrl ? `${ctx.shopUrl}/?category=__offers__` : undefined;
      return a.confirmed === true ? { applied: true, ...data, offers_url: offersUrl } : { preview: true, ...data };
    }
    case "list_offers": {
      const limit = Math.min(Number(a.limit) || 50, LIST_MAX);
      const { data, error, count } = await admin.from("products")
        .select("id, name, price, price_promotional, variants", { count: "exact" })
        .eq("tenant_id", tenantId).eq("has_offer", true)
        .order("position", { ascending: true, nullsFirst: false }).limit(limit);
      if (error) return { error: error.message };
      // deno-lint-ignore no-explicit-any
      const offers = (data ?? []).map((p: any) => {
        // deno-lint-ignore no-explicit-any
        const vars = Array.isArray(p.variants) ? p.variants.filter((v: any) => Number(v?.originalPrice) > Number(v?.price)) : [];
        const price = Number(p.price_promotional) > 0 ? Number(p.price) : Number(vars[0]?.originalPrice) || Number(p.price);
        const offer = Number(p.price_promotional) > 0 ? Number(p.price_promotional) : Number(vars[0]?.price) || null;
        return { id: p.id, name: p.name, price, offer_price: offer, variants_on_offer: vars.length || undefined };
      });
      return { total: count ?? offers.length, offers, offers_url: ctx.shopUrl ? `${ctx.shopUrl}/?category=__offers__` : undefined };
    }
    case "list_coupons": {
      const { data, error } = await admin.from("tenant_discounts")
        .select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, usage_count, starts_at, ends_at, is_active")
        .eq("tenant_id", tenantId).eq("type", "code").order("created_at", { ascending: false });
      if (error) return { error: error.message };
      const now = Date.now();
      // deno-lint-ignore no-explicit-any
      return { coupons: (data ?? []).map((c: any) => ({ ...c, status: couponState(c, now) })) };
    }
    case "create_coupon": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para crear cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "El código debe tener de 3 a 30 letras o números, sin espacios" };
      const fields0 = couponFields(a, false, (await ecommerceConfig(tenantId))?.timezone || "UTC");
      if ("error" in fields0) return fields0;
      const scope = discountScopeFields(a, ["order", "products", "categories"]);
      if ("error" in scope) return scope;
      const fields = { ...fields0, ...scope };
      const { data, error } = await admin.from("tenant_discounts").insert({
        tenant_id: tenantId, type: "code", code, name: String(a.name ?? "").trim() || `Cupón ${code}`, is_active: true, ...fields,
      }).select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, ends_at, is_active").single();
      if (error) return { error: /duplicate|unique/i.test(error.message) ? `Ya existe un cupón ${code}` : error.message };
      return { created: true, coupon: data };
    }
    case "update_coupon": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "Falta el código del cupón" };
      const fields = couponFields(a, true, a.ends_at ? (await ecommerceConfig(tenantId))?.timezone || "UTC" : "UTC");
      if ("error" in fields) return fields;
      const scope = discountScopeFields(a, ["order", "products", "categories"]);
      if ("error" in scope) return scope;
      const patch: Record<string, unknown> = { ...fields, ...scope, updated_at: new Date().toISOString() };
      if (typeof a.is_active === "boolean") patch.is_active = a.is_active;
      if (a.name !== undefined) patch.name = String(a.name).trim() || `Cupón ${code}`;
      if (a.new_code !== undefined) {
        const nc = couponCode(a.new_code);
        if (!nc) return { error: "El código nuevo debe tener de 3 a 30 letras o números" };
        patch.code = nc;
      }
      const { data, error } = await admin.from("tenant_discounts").update(patch)
        .eq("tenant_id", tenantId).eq("type", "code").ilike("code", code.replace(/[_%\\]/g, "\\$&"))
        .select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, ends_at, is_active");
      if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya existe un cupón con ese código" : error.message };
      if (!data?.length) return { error: `No hay un cupón ${code}` };
      return { updated: true, coupon: data[0] };
    }
    case "delete_coupon": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar el cupón." };
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para eliminar cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "Falta el código del cupón" };
      const { error, count } = await admin.from("tenant_discounts").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("type", "code").ilike("code", code.replace(/[_%\\]/g, "\\$&"));
      if (error) return { error: error.message };
      return count ? { deleted: true } : { error: `No hay un cupón ${code}` };
    }
    case "list_discounts": {
      const { data, error } = await admin.from("tenant_discounts").select(DISCOUNT_COLS)
        .eq("tenant_id", tenantId).in("type", ["code", "order_value", "automatic", "free_shipping", "package", "bogo"])
        .order("created_at", { ascending: false });
      if (error) return { error: error.message };
      const now = Date.now();
      return {
        // deno-lint-ignore no-explicit-any
        discounts: (data ?? []).map(({ applied_product_ids, ...d }: any) => ({
          ...d,
          status: couponState(d, now),
          products_on_offer: d.type === "automatic" ? (applied_product_ids?.length ?? 0) : undefined,
        })),
      };
    }
    case "create_discount":
    case "update_discount": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar descuentos." };
      const isNew = name === "create_discount";
      let type = String(a.type ?? "");
      if (isNew) {
        if (!["order_value", "automatic", "free_shipping"].includes(type)) return { error: "type debe ser order_value, automatic o free_shipping (para cupones usa create_coupon)" };
        if (!String(a.name ?? "").trim()) return { error: "Falta el título (name) del descuento" };
      } else {
        const { data: cur } = await admin.from("tenant_discounts").select("type").eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
        if (!cur) return { error: `No hay un descuento con id ${a.id}` };
        type = cur.type;
      }
      const tz = (await ecommerceConfig(tenantId))?.timezone || "UTC";
      const row: Record<string, unknown> = {};
      if (type !== "free_shipping" && (isNew || a.value !== undefined || a.value_type !== undefined)) {
        const f = couponFields({ value_type: a.value_type, value: a.value }, !isNew, tz);
        if ("error" in f) return f;
        if (type === "automatic" && (f.value_type ?? "percent") === "percent" && Number(f.value) >= 100) return { error: "El porcentaje debe ser menor a 100" };
        Object.assign(row, f);
      }
      if (a.min_order !== undefined) {
        const m = Number(a.min_order);
        if (!(m >= 0)) return { error: "Compra mínima inválida" };
        row.min_order = m;
      }
      const scope = discountScopeFields(a, type === "automatic" ? ["all", "products", "categories"] : type === "code" ? ["order", "products", "categories"] : ["order"]);
      if ("error" in scope) return scope;
      Object.assign(row, scope);
      for (const k of ["starts_at", "ends_at"] as const) {
        if (a[k] === undefined) continue;
        const s = String(a[k] ?? "").trim();
        if (!s) row[k] = null;
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: `${k} debe ser YYYY-MM-DD` };
        else row[k] = k === "ends_at" ? endOfDayIso(s, tz) : startOfDayIso(s, tz);
      }
      if (a.name !== undefined) row.name = String(a.name).trim();
      if (typeof a.is_active === "boolean") row.is_active = a.is_active;
      if (isNew && type === "order_value" && !(Number(row.min_order) > 0) && !(Number(row.min_items) > 0)) {
        return { error: "El descuento por valor del pedido necesita min_order o min_items" };
      }
      let saved;
      if (isNew) {
        const { data, error } = await admin.from("tenant_discounts").insert({
          tenant_id: tenantId, type, is_active: true,
          applies_to: type === "automatic" ? "all" : "order",
          ...(type === "free_shipping" ? { value_type: "percent", value: 0, free_shipping: true } : {}),
          ...row,
        }).select(DISCOUNT_COLS).single();
        if (error) return { error: error.message };
        saved = data;
      } else {
        const { data, error } = await admin.from("tenant_discounts").update({ ...row, updated_at: new Date().toISOString() })
          .eq("tenant_id", tenantId).eq("id", Number(a.id)).select(DISCOUNT_COLS).single();
        if (error) return { error: error.message };
        saved = data;
      }
      let offers: unknown;
      if (type === "automatic") {
        const { data: sync, error } = await admin.rpc("sync_automatic_discount", { p_id: saved.id });
        if (error) return { error: error.message };
        offers = sync;
      }
      return { [isNew ? "created" : "updated"]: true, discount: { ...saved, applied_product_ids: undefined }, offers };
    }
    case "delete_discount": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar el descuento." };
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para eliminar descuentos." };
      const { error, count } = await admin.from("tenant_discounts").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("id", Number(a.id));
      if (error) return { error: error.message };
      return count ? { deleted: true } : { error: `No hay un descuento con id ${a.id}` };
    }
    case "list_categories": {
      const { data } = await admin.from("categories").select("id, name").eq("tenant_id", tenantId)
        .eq("is_view_all", false).order("position", { ascending: true });
      return { categories: data ?? [] };
    }
    case "create_category": {
      const name = String(a.name ?? "").trim();
      if (!name) return { error: "Falta el nombre" };
      const { data: maxRow } = await admin.from("categories").select("position").eq("tenant_id", tenantId)
        .order("position", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      const { data, error } = await admin.from("categories").insert({
        name, tenant_id: tenantId, auth_user_id: ctx.link.auth_user_id, position: (Number(maxRow?.position) || 0) + 1,
      }).select("id, name").single();
      if (error) return { error: error.message };
      return { created: true, category: data };
    }
    case "list_orders": {
      const productId = Number(a.product_id) || 0;
      const productName = String(a.product_name ?? "").trim().toLowerCase();
      const byProduct = !!(productId || productName);
      const days = Math.min(Number(a.days) || (byProduct ? 90 : 7), 365);
      const limit = Math.min(Number(a.limit) || (byProduct ? 30 : 10), 30);
      const since = new Date(Date.now() - days * 86400_000).toISOString();
      let q = admin.from("orders")
        .select(`id, order_number, name, phone, status, stage_id, total_usd, payment_method, source, created_at${byProduct ? ", products" : ""}`, { count: "exact" })
        .eq("tenant_id", tenantId).gte("created_at", since).order("created_at", { ascending: false });
      const defs = await statusDefs(tenantId);
      if (a.status) {
        const def = findStatus(defs, a.status);
        if (!def) return { error: `No hay un estado «${a.status}». Estados: ${defs.map((d) => d.label).join(", ")}` };
        q = def.custom ? q.eq("stage_id", def.key) : q.eq("status", def.key);
      }
      if (a.search?.trim()) q = q.or(`name.ilike.%${a.search.trim()}%,phone.ilike.%${digits(a.search)}%`);
      // productId se guarda como número o, en órdenes viejas, como texto.
      if (productId) q = q.or(`products.cs.[{"productId":${productId}}],products.cs.[{"productId":"${productId}"}]`);
      const { data, error, count } = await q.limit(byProduct ? 1000 : 200);
      if (error) return { error: error.message };
      // deno-lint-ignore no-explicit-any
      let rows: any[] = ((data ?? []) as any[]).map(({ stage_id, ...r }) => ({ ...r, status_label: statusLabel(defs, r.status, stage_id) }));
      if (!byProduct) {
        const total = rows.reduce((acc, r) => acc + (Number(r.total_usd) || 0), 0);
        return { days, total_orders: count ?? rows.length, total_usd: Math.round(total * 100) / 100, orders: rows.slice(0, limit) };
      }
      // Solo las líneas de ese producto (por id, o por nombre si no hay id).
      // deno-lint-ignore no-explicit-any
      const matches = (it: any) => productId ? Number(it.productId) === productId : String(it.name ?? "").toLowerCase().includes(productName);
      rows = rows.map((r) => {
        const lines = (Array.isArray(r.products) ? r.products : []).filter(matches);
        const { products: _p, ...order } = r;
        return {
          ...order,
          units: lines.reduce((acc: number, it: { quantity?: number }) => acc + (Number(it.quantity) || 0), 0),
          product_total_usd: Math.round(lines.reduce((acc: number, it: { total?: number }) => acc + (Number(it.total) || 0), 0) * 100) / 100,
          lines: lines.map((it: { name: string; quantity: number; variantName?: string; size?: string }) =>
            [it.quantity, "×", it.name, it.variantName, it.size].filter(Boolean).join(" ")),
        };
      }).filter((r) => r.lines.length);
      const valid = rows.filter((r) => r.status !== "cancelled");
      return {
        days, product_id: productId || undefined, product_name: productName || undefined,
        total_orders: rows.length,
        units_sold: valid.reduce((acc, r) => acc + r.units, 0),
        product_sales_usd: Math.round(valid.reduce((acc, r) => acc + r.product_total_usd, 0) * 100) / 100,
        note: "units_sold y product_sales_usd no cuentan órdenes canceladas.",
        orders: rows.slice(0, limit),
        more: rows.length > limit ? rows.length - limit : 0,
      };
    }
    case "get_order": {
      if (!a.order_number && !a.id) return { error: "Indica el número de orden" };
      const data = await findOrder(tenantId, a);
      if (!data) return { error: "Orden no encontrada" };
      // Productos con su product_id para poder editarlos con update_product.
      return { ...orderView(data, ctx.shopUrl), status_label: statusLabel(await statusDefs(tenantId), data.status, data.stage_id) };
    }
    case "create_order": {
      const name = String(a.name ?? "").trim();
      if (!name) return { error: "Falta el nombre del cliente" };
      if (!Array.isArray(a.items) || !a.items.length) return { error: "La orden necesita al menos un producto" };
      const built = await buildOrderItems(tenantId, a.items);
      if (built.error) return { error: built.error };
      const items = built.items!;
      const status = ["pending", "completed", "credit"].includes(a.status) ? a.status : "pending";
      const shippingFee = Number(a.shipping_fee) || 0;
      const totalUsd = Math.round((itemsTotal(items) + shippingFee) * 100) / 100;
      const rate = await dualRate(tenantId);
      // Alta manual: source='manual' → los triggers no le escriben al cliente.
      const { data, error } = await admin.from("orders").insert({
        tenant_id: tenantId, name, phone: a.phone ? digits(a.phone) : null, comments: a.comments ?? null,
        status, products: items, total_usd: totalUsd, total_bs: rate ? Math.round(totalUsd * rate * 100) / 100 : 0,
        shipping_fee: shippingFee, payment_method: a.payment_method || null, source: "manual",
      }).select(ORDER_FIELDS).single();
      if (error) {
        if (error.message.includes("order_limit_reached")) {
          return { error: "Llegó al límite de órdenes de su plan este mes. Ofrece mejorar el plan." };
        }
        return { error: error.message };
      }
      if (deductsStock(status)) await moveStock(tenantId, items, "deduct");
      return { created: true, order: orderView(data, ctx.shopUrl) };
    }
    case "update_order": {
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const patch: Record<string, unknown> = {};
      if (a.name !== undefined) patch.name = String(a.name).trim();
      if (a.phone !== undefined) patch.phone = a.phone ? digits(a.phone) : null;
      if (a.comments !== undefined) patch.comments = a.comments;
      if (a.payment_method !== undefined) patch.payment_method = a.payment_method || null;
      if (a.shipping_fee !== undefined) patch.shipping_fee = Number(a.shipping_fee) || 0;
      // deno-lint-ignore no-explicit-any
      let newItems: any[] | null = null;
      if (Array.isArray(a.items)) {
        if (!a.items.length) return { error: "La orden necesita al menos un producto" };
        const built = await buildOrderItems(tenantId, a.items);
        if (built.error) return { error: built.error };
        newItems = built.items!;
        patch.products = newItems;
      }
      if (newItems || patch.shipping_fee !== undefined) {
        // deno-lint-ignore no-explicit-any
        const items = newItems ?? (before.products as any[] ?? []);
        const fee = patch.shipping_fee !== undefined ? Number(patch.shipping_fee) : Number(before.shipping_fee) || 0;
        const totalUsd = Math.round((itemsTotal(items) + fee - (Number(before.discount_amount) || 0)) * 100) / 100;
        patch.total_usd = totalUsd;
        const rate = await dualRate(tenantId);
        if (rate) patch.total_bs = Math.round(totalUsd * rate * 100) / 100;
      }
      if (!Object.keys(patch).length) return { error: "No indicaste qué cambiar" };
      const { data, error } = await admin.from("orders").update(patch).eq("id", before.id).eq("tenant_id", tenantId)
        .select(ORDER_FIELDS).single();
      if (error) return { error: error.message };
      // Orden que ya descontó stock y cambia sus productos: repone lo viejo y descuenta lo nuevo.
      if (newItems && deductsStock(before.status)) {
        await moveStock(tenantId, before.products ?? [], "restore");
        await moveStock(tenantId, newItems, "deduct");
      }
      return { updated: true, changed: Object.keys(patch), order: orderView(data, ctx.shopUrl) };
    }
    case "set_order_status": {
      const defs = await statusDefs(tenantId);
      const target = findStatus(defs, a.status);
      if (!target) return { error: `No hay un estado «${a.status}». Estados: ${defs.map((d) => d.label).join(", ")}` };
      const status = target.base_status;
      const stageId = target.custom ? target.key : null;
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const fromLabel = statusLabel(defs, before.status, before.stage_id);
      if (before.status === status && (before.stage_id ?? null) === stageId) return { unchanged: true, status: target.label };
      const patch: Record<string, unknown> = { status, stage_id: stageId };
      // Al salir de "pendiente", el Bs queda fijo con la tasa del día (igual que el panel).
      if (before.status === "pending" && status !== "pending" && Number(before.total_usd) > 0) {
        const rate = await dualRate(tenantId);
        if (rate) patch.total_bs = Number(before.total_usd) * rate;
      }
      const { data, error } = await admin.from("orders").update(patch).eq("id", before.id).eq("tenant_id", tenantId)
        .select(ORDER_FIELDS).single();
      if (error) return { error: error.message };
      const was = deductsStock(before.status), will = deductsStock(status);
      if (!was && will) await moveStock(tenantId, before.products ?? [], "deduct");
      else if (was && !will) await moveStock(tenantId, before.products ?? [], "restore");
      const notified = !["manual", "pos"].includes(before.source ?? "public");
      return {
        updated: true, from: fromLabel, to: target.label, customer_notified: notified && before.status !== status,
        order: { ...orderView(data, ctx.shopUrl), status_label: target.label },
      };
    }
    case "delete_order": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar la orden." };
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const { error } = await admin.from("orders").delete().eq("id", before.id).eq("tenant_id", tenantId);
      if (error) return { error: error.message };
      if (deductsStock(before.status)) await moveStock(tenantId, before.products ?? [], "restore");
      return { deleted: true, order_number: before.order_number };
    }
    case "list_order_statuses": {
      return {
        statuses: (await statusDefs(tenantId)).map(statusView),
        note: "behaves_like es el estado base cuyo comportamiento copia. hidden = no se muestra en el tablero ni en los selectores.",
      };
    }
    case "manage_order_status": {
      const action = String(a.action ?? "");
      const defs = await statusDefs(tenantId);
      let color: string | undefined;
      if (a.color !== undefined) {
        const c = String(a.color).trim();
        color = /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : COLOR_NAMES[normLabel(c)];
        if (!color) return { error: "Color inválido: usa un hex #rrggbb o un nombre (verde, azul, morado…)" };
      }
      const name = a.name !== undefined ? String(a.name).trim() : undefined;
      if (name !== undefined && (!name || name.length > 40)) return { error: "El nombre debe tener entre 1 y 40 caracteres" };
      const taken = (n: string, except?: StatusDef) => defs.some((d) => d !== except && normLabel(d.label) === normLabel(n));
      const hasFlags = ["counts_as_sale", "deducts_stock", "paid"].some((k) => a[k] !== undefined);

      if (action === "create") {
        if (!name) return { error: "Falta el nombre del estado" };
        if (taken(name)) return { error: `Ya hay un estado «${name}»` };
        const used = new Set(defs.map((d) => d.color));
        const def: StatusDef = {
          key: "", label: name, color: color ?? STAGE_COLORS.find((c) => !used.has(c)) ?? STAGE_COLORS[4],
          base_status: statusFromFlags(a), custom: true, hidden: a.hidden === true, position: 0, row_id: null,
        };
        // Como en el panel: antes de los base del final (Completada, A crédito, Cancelada).
        const idx = defs.findIndex((d) => !d.custom && d.base_status !== "pending");
        defs.splice(idx === -1 ? defs.length : idx, 0, def);
        const err = await saveStatusOrder(tenantId, defs);
        if (err) return { error: err };
        const created = (await statusDefs(tenantId)).find((d) => d.custom && normLabel(d.label) === normLabel(name));
        return { ok: true, action, status: created ? statusView(created) : statusView(def) };
      }

      const def = findStatus(defs, a.status);
      if (!def) return { error: `No hay un estado «${a.status ?? ""}». Estados: ${defs.map((d) => d.label).join(", ")}` };
      const countOrders = async () => {
        if (!def.custom) return 0;
        const { count } = await admin.from("orders").select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId).eq("stage_id", def.key);
        return count ?? 0;
      };

      if (action === "update") {
        if (name !== undefined && taken(name, def)) return { error: `Ya hay un estado «${name}»` };
        if (a.hidden === true && !def.custom && def.base_status === "pending") {
          return { error: "Pendiente no se puede ocultar: ahí llegan los pedidos nuevos." };
        }
        let base = def.base_status;
        if (hasFlags) {
          if (!def.custom) return { error: "Los estados base tienen su comportamiento fijo; solo se les cambia nombre, color o si se ocultan." };
          const merged: Record<string, unknown> = { ...statusBehavior(def.base_status) };
          for (const k of ["counts_as_sale", "deducts_stock", "paid"]) if (a[k] !== undefined) merged[k] = a[k] === true;
          // Desmarcar uno desmarca los de arriba (misma escalera que los checks del panel).
          if (a.deducts_stock === false) merged.paid = false;
          if (a.counts_as_sale === false) merged.deducts_stock = merged.paid = false;
          base = statusFromFlags(merged);
          if (base !== def.base_status) {
            const n = await countOrders();
            if (n > 0) return { error: `«${def.label}» tiene ${n} órdenes: muévelas a otro estado antes de cambiar lo que hace.` };
          }
        }
        if (name === undefined && color === undefined && a.hidden === undefined && base === def.base_status) {
          return { error: "No indicaste qué cambiar" };
        }
        Object.assign(def, {
          label: name ?? def.label, color: color ?? def.color, base_status: base,
          hidden: a.hidden !== undefined ? a.hidden === true : def.hidden,
        });
        const err = await saveStatusOrder(tenantId, defs);
        if (err) return { error: err };
        return { ok: true, action, status: statusView(def) };
      }

      if (action === "delete") {
        if (!def.custom) return { error: "Los estados base no se eliminan; se pueden ocultar (menos Pendiente)." };
        const n = await countOrders();
        if (a.confirmed !== true) {
          return {
            error: "Pide confirmación al dueño antes de eliminar el estado.",
            orders_in_status: n, orders_go_to: BASE_STATUS_META[def.base_status].label,
          };
        }
        const { error } = await admin.from("order_stages").delete().eq("id", def.key).eq("tenant_id", tenantId).is("system_status", null);
        if (error) return { error: error.message };
        return { ok: true, action, status: statusView(def), orders_moved: n, orders_now_in: statusLabel(defs, def.base_status) };
      }
      return { error: "action debe ser create, update o delete" };
    }
    case "get_exchange_rate": {
      const [{ data: cfg }, { data: bcv }] = await Promise.all([
        admin.from("tenant_currency_config").select("exchange_rate_type, custom_rate, show_dual_currency")
          .eq("tenant_id", tenantId).maybeSingle(),
        admin.from("bcv_rates").select("usd, eur, fecha_bcv").order("fecha_bcv", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const type = cfg?.exchange_rate_type && cfg.exchange_rate_type !== "none" ? cfg.exchange_rate_type : "bcv_usd";
      const rateInUse = type === "custom" ? Number(cfg?.custom_rate) || 0 : type === "bcv_eur" ? Number(bcv?.eur) || 0 : Number(bcv?.usd) || 0;
      return {
        type_in_use: type, rate_in_use: rateInUse, show_dual_currency: !!cfg?.show_dual_currency,
        bcv_usd: Number(bcv?.usd) || null, bcv_eur: Number(bcv?.eur) || null, bcv_date: bcv?.fecha_bcv?.slice(0, 10) ?? null,
        custom_rate: cfg?.custom_rate != null ? Number(cfg.custom_rate) : null,
        note: "type: bcv_usd = BCV dólar, bcv_eur = BCV euro, custom = tasa propia de la tienda. Montos en Bs = $ × rate_in_use.",
      };
    }
    case "set_exchange_rate": {
      const type = String(a.type);
      if (!["bcv_usd", "bcv_eur", "custom"].includes(type)) return { error: "type debe ser bcv_usd, bcv_eur o custom" };
      // deno-lint-ignore no-explicit-any
      const row: Record<string, any> = { tenant_id: tenantId, exchange_rate_type: type, updated_at: new Date().toISOString() };
      if (type === "custom") {
        const rate = Number(a.custom_rate);
        if (!(rate > 0)) return { error: "Para una tasa propia necesito el valor (Bs por $)" };
        row.custom_rate = rate;
      }
      const { error } = await admin.from("tenant_currency_config").upsert(row, { onConflict: "tenant_id" });
      if (error) return { error: error.message };
      return { ok: true, type, custom_rate: row.custom_rate ?? null };
    }
    case "get_store_settings": {
      const [cfg, { data: t }, { data: hours }, { data: pms }, { data: notif }, { data: cur }] = await Promise.all([
        ecommerceConfig(tenantId),
        admin.from("tenants").select("name, slug, country_code, country, custom_domain, whatsapp_notify_numbers_limit").eq("id", tenantId).maybeSingle(),
        admin.from("tenant_business_hours").select("day_of_week, open_time, close_time, is_open").eq("tenant_id", tenantId).order("day_of_week"),
        admin.from("payment_methods").select("id, name, is_active, details").eq("tenant_id", tenantId).order("created_at"),
        admin.from("whatsapp_notification_settings").select("type, enabled, recipient_number, recipient_number_2").eq("tenant_id", tenantId),
        admin.from("tenant_currency_config").select("product_currency, display_currency, show_dual_currency, exchange_rate_type, custom_rate")
          .eq("tenant_id", tenantId).maybeSingle(),
      ]);
      const byType = new Map((notif ?? []).map((n) => [n.type, n]));
      return {
        name: t?.name, slug: t?.slug, country_code: t?.country_code, url: ctx.shopUrl,
        description: htmlText(cfg.description).slice(0, 1500),
        logo: cfg.logo, banner: cfg.banner, theme_color: cfg.theme_color, template: cfg.template,
        is_accepting_orders: cfg.is_accepting_orders, is_visible: cfg.is_visible,
        whatsapp_sellers: cfg.whatsapp_buttons ?? [], whatsapp_order_message: cfg.whatsapp_order_message,
        social_links: cfg.social_links, state: cfg.state, city: cfg.city, timezone: cfg.timezone,
        default_language: cfg.default_language, tax_rate: cfg.tax_rate, tax_label: cfg.tax_label,
        notify_weekly_report: cfg.notify_weekly_report,
        business_hours: (hours ?? []).length
          ? hours!.map((h) => ({
            day: h.day_of_week, day_name: DAYS_ES[h.day_of_week], is_open: h.is_open,
            open: h.open_time?.slice(0, 5), close: h.close_time?.slice(0, 5),
            ...(h.open_time === h.close_time ? { note: "24 horas" } : {}),
          }))
          : "sin configurar (08:00–20:00 todos los días)",
        payment_methods: (pms ?? []).map((m) => {
          const { __adjustType: _t, __adjustMode: _m, __adjustValue: _v, __adjustVisible: _vi, ...details } = m.details ?? {};
          return { id: m.id, name: m.name, is_active: m.is_active, details, adjustment: adjustmentSummary(m.details) };
        }),
        shipping_methods: (cfg.shipping_methods ?? []).map((m: Record<string, unknown>) => ({
          id: m.id, name: m.name, type: m.type, fee: m.fee, is_active: m.isActive, is_default: m.isDefault,
          instructions: m.instructions, address: m.address, request_address: m.requestCustomerAddress,
        })),
        whatsapp_notifications: {
          order_received: byType.get("order_received")?.enabled ?? true,
          order_completed: byType.get("order_completed")?.enabled ?? false,
          recipient_number: byType.get("order_received")?.recipient_number ?? null,
          recipient_number_2: byType.get("order_received")?.recipient_number_2 ?? null,
          max_numbers: t?.whatsapp_notify_numbers_limit ?? 1,
        },
        currency: cur ?? null,
        design_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/ecommerce-config` : undefined,
      };
    }
    case "update_store_settings": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      // deno-lint-ignore no-explicit-any
      const patch: Record<string, any> = {};
      const changed: string[] = [];
      const wantsLogo = a.logo_from_photo || a.logo_photo_number !== undefined;
      const wantsBanner = a.banner_from_photo || a.banner_photo_number !== undefined;
      if ((wantsLogo || wantsBanner) && !ctx.pendingPhotos.length) {
        return { error: "No hay foto pendiente: pídele que mande la imagen primero." };
      }
      const badSetting = badPhotoNumbers(ctx, [a.logo_photo_number, a.banner_photo_number].filter((n) => n !== undefined));
      if (badSetting.length) return { error: `No existe la foto ${badSetting.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      if (wantsLogo) {
        patch.logo = pickPhotos(ctx, [a.logo_photo_number ?? 1])[0];
        changed.push("logo");
      }
      if (wantsBanner) {
        patch.banner = pickPhotos(ctx, [a.banner_photo_number ?? (wantsLogo && ctx.pendingPhotos[1] ? 2 : 1)])[0];
        changed.push("banner");
      }
      if (a.remove_banner) { patch.banner = null; changed.push("banner"); }
      if (typeof a.description === "string") { patch.description = textToHtml(a.description.slice(0, 3000)); changed.push("descripción"); }
      if (typeof a.theme_color === "string") {
        if (!/^#[0-9a-f]{6}$/i.test(a.theme_color)) return { error: "theme_color debe ser hex de 6 dígitos, ej. #0f402c" };
        patch.theme_color = a.theme_color; changed.push("color");
      }
      for (const k of ["is_accepting_orders", "is_visible", "notify_weekly_report"]) {
        if (typeof a[k] === "boolean") { patch[k] = a[k]; changed.push(k); }
      }
      if (typeof a.whatsapp_order_message === "string") {
        if (a.whatsapp_order_message.length > 1000) return { error: "El mensaje de WhatsApp admite máximo 1000 caracteres." };
        patch.whatsapp_order_message = a.whatsapp_order_message; changed.push("mensaje de WhatsApp del pedido");
      }
      for (const k of ["state", "city", "tax_label", "default_language"]) {
        if (typeof a[k] === "string") { patch[k] = a[k].trim() || null; changed.push(k); }
      }
      if (typeof a.timezone === "string") {
        try { new Intl.DateTimeFormat("es", { timeZone: a.timezone }); } catch { return { error: `Zona horaria inválida: ${a.timezone}` }; }
        patch.timezone = a.timezone; changed.push("zona horaria");
      }
      if (a.tax_rate !== undefined) { patch.tax_rate = Number(a.tax_rate) > 0 ? Number(a.tax_rate) : null; changed.push("impuesto"); }
      if (a.social_links && typeof a.social_links === "object") {
        const cfg = await ecommerceConfig(tenantId);
        const links = { instagram: { url: "", visible: false }, facebook: { url: "", visible: false }, tiktok: { url: "", visible: false }, ...(cfg.social_links ?? {}) };
        for (const net of ["instagram", "facebook", "tiktok"]) {
          if (typeof a.social_links[net] === "string") {
            const url = a.social_links[net].trim();
            links[net as "instagram"] = { url, visible: !!url };
          }
        }
        patch.social_links = links; changed.push("redes sociales");
      }
      if (Object.keys(patch).length) {
        const err = await patchEcommerceConfig(tenantId, patch);
        if (err) return { error: err };
      }
      // deno-lint-ignore no-explicit-any
      const tPatch: Record<string, any> = {};
      if (typeof a.name === "string" && a.name.trim()) { tPatch.name = a.name.trim().slice(0, 80); changed.push("nombre"); }
      if (typeof a.country_code === "string" && /^[a-z]{2}$/i.test(a.country_code)) {
        tPatch.country_code = a.country_code.toUpperCase(); changed.push("país");
      }
      if (Object.keys(tPatch).length) {
        const { error } = await admin.from("tenants").update({ ...tPatch, updated_at: new Date().toISOString() }).eq("id", tenantId);
        if (error) return { error: error.message };
      }
      // deno-lint-ignore no-explicit-any
      const cPatch: Record<string, any> = {};
      for (const k of ["product_currency", "display_currency"]) {
        if (typeof a[k] === "string" && /^[a-z]{3}$/i.test(a[k])) { cPatch[k] = a[k].toUpperCase(); changed.push(k); }
      }
      if (typeof a.show_dual_currency === "boolean") { cPatch.show_dual_currency = a.show_dual_currency; changed.push("doble moneda"); }
      if (Object.keys(cPatch).length) {
        const { error } = await admin.from("tenant_currency_config")
          .upsert({ tenant_id: tenantId, ...cPatch, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
        if (error) return { error: error.message };
      }
      if (!changed.length) return { error: "No indicaste nada para cambiar." };
      return { ok: true, changed, url: ctx.shopUrl };
    }
    case "set_business_hours": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const { data: rows } = await admin.from("tenant_business_hours").select("day_of_week, open_time, close_time, is_open").eq("tenant_id", tenantId);
      const week = [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const r = (rows ?? []).find((x) => x.day_of_week === d);
        return { day_of_week: d, open_time: r?.open_time?.slice(0, 5) ?? "08:00", close_time: r?.close_time?.slice(0, 5) ?? "20:00", is_open: r?.is_open ?? true };
      });
      if (a.open_24h) for (const w of week) Object.assign(w, { open_time: "00:00", close_time: "00:00", is_open: true });
      if (a.all_days) {
        const open = normTime(a.all_days.open), close = normTime(a.all_days.close);
        if (!open || !close) return { error: "Horas inválidas: usa HH:MM (24 h), ej. 08:00 y 20:00" };
        for (const w of week) Object.assign(w, { open_time: open, close_time: close, is_open: true });
      }
      for (const d of Array.isArray(a.days) ? a.days : []) {
        const w = week[Number(d.day)];
        if (!w) return { error: `Día inválido: ${d.day} (0=domingo … 6=sábado)` };
        if (d.open !== undefined) { const t = normTime(d.open); if (!t) return { error: `Hora inválida: ${d.open}` }; w.open_time = t; }
        if (d.close !== undefined) { const t = normTime(d.close); if (!t) return { error: `Hora inválida: ${d.close}` }; w.close_time = t; }
        if (typeof d.is_open === "boolean") w.is_open = d.is_open;
        else if (d.open !== undefined || d.close !== undefined) w.is_open = true;
      }
      const { error } = await admin.from("tenant_business_hours").upsert(
        week.map((w) => ({ tenant_id: tenantId, ...w, updated_at: new Date().toISOString() })),
        { onConflict: "tenant_id,day_of_week" },
      );
      if (error) return { error: error.message };
      return {
        ok: true,
        week: week.map((w) => `${DAYS_ES[w.day_of_week]}: ${!w.is_open ? "cerrado" : w.open_time === w.close_time ? "24 horas" : `${w.open_time}–${w.close_time}`}`),
      };
    }
    case "set_whatsapp_sellers": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const sellers = (Array.isArray(a.sellers) ? a.sellers : [])
        .map((x: { name?: string; number?: string }) => ({ name: String(x.name ?? "").trim().slice(0, 40), number: normPhone(x.number) }))
        .filter((x: { name: string; number: string }) => x.name && x.number.replace(/\D/g, "").length >= 8);
      if (sellers.length > 3) return { error: "Máximo 3 vendedores de WhatsApp." };
      const err = await patchEcommerceConfig(tenantId, { whatsapp_buttons: sellers });
      if (err) return { error: err };
      return { ok: true, sellers };
    }
    case "set_order_notifications": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const [{ data: rows }, { data: t }] = await Promise.all([
        admin.from("whatsapp_notification_settings").select("type, enabled, recipient_number, recipient_number_2").eq("tenant_id", tenantId),
        admin.from("tenants").select("whatsapp_notify_numbers_limit").eq("id", tenantId).maybeSingle(),
      ]);
      const byType = new Map((rows ?? []).map((r) => [r.type, r]));
      const rec = byType.get("order_received"), comp = byType.get("order_completed");
      let n1 = rec?.recipient_number ?? null, n2 = rec?.recipient_number_2 ?? null;
      if (a.recipient_number !== undefined) n1 = normPhone(a.recipient_number) || null;
      if (a.recipient_number_2 !== undefined) {
        n2 = normPhone(a.recipient_number_2) || null;
        if (n2 && (t?.whatsapp_notify_numbers_limit ?? 1) < 2) return { error: "Su plan solo permite 1 número para los avisos de pedidos." };
      }
      const receivedOn = typeof a.order_received === "boolean" ? a.order_received : rec?.enabled ?? true;
      const completedOn = typeof a.order_completed === "boolean" ? a.order_completed : comp?.enabled ?? false;
      const { error } = await admin.from("whatsapp_notification_settings").upsert([
        { tenant_id: tenantId, type: "order_received", enabled: receivedOn, recipient_number: n1, recipient_number_2: n2, meta_template_name: "order_received", language_code: "es" },
        { tenant_id: tenantId, type: "order_completed", enabled: completedOn, recipient_number: null, recipient_number_2: null, meta_template_name: "order_completed", language_code: "es" },
      ], { onConflict: "tenant_id,type" });
      if (error) return { error: error.message };
      return { ok: true, order_received: receivedOn, order_completed: completedOn, recipient_number: n1, recipient_number_2: n2 };
    }
    case "manage_payment_method": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const { data: list } = await admin.from("payment_methods").select("id, name, is_active, details").eq("tenant_id", tenantId);
      const find = () => (list ?? []).find((m) => (a.id && m.id === Number(a.id)) ||
        (!a.id && a.name && m.name.toLowerCase() === String(a.name).toLowerCase()));
      // deno-lint-ignore no-explicit-any
      const applyAdjust = (details: Record<string, any>) => {
        const adj = a.adjustment;
        if (!adj) return details;
        if (!adj.type || adj.type === "none") {
          const { __adjustType: _t, __adjustMode: _m, __adjustValue: _v, __adjustVisible: _vi, ...rest } = details;
          return rest;
        }
        if (!(Number(adj.value) > 0)) throw new Error("El descuento/recargo necesita un valor mayor a 0");
        return { ...details, __adjustType: adj.type, __adjustMode: adj.mode === "fixed" ? "fixed" : "percent", __adjustValue: String(adj.value), __adjustVisible: "1" };
      };
      // deno-lint-ignore no-explicit-any
      const cleanDetails = (d: any) => Object.fromEntries(Object.entries(d ?? {}).filter(([k, v]) => !k.startsWith("__") && typeof v === "string").map(([k, v]) => [k, (v as string).trim()]));
      try {
        if (a.action === "create") {
          const name = String(a.name ?? "").trim();
          if (!name) return { error: "Falta el nombre del método" };
          if (find()) return { error: `Ya existe el método «${name}»; usa update` };
          const details = applyAdjust(cleanDetails(a.details));
          const { data, error } = await admin.from("payment_methods")
            .insert({ tenant_id: tenantId, name, icon: "wallet", is_active: a.is_active ?? true, details }).select("id, name").single();
          if (error) return { error: error.message };
          return { ok: true, action: "create", method: data, adjustment: adjustmentSummary(details) };
        }
        const m = find();
        if (!m) return { error: "No encontré ese método de pago", methods: (list ?? []).map((x) => ({ id: x.id, name: x.name })) };
        if (a.action === "delete") {
          const { error } = await admin.from("payment_methods").delete().eq("id", m.id).eq("tenant_id", tenantId);
          if (error) return { error: error.message };
          return { ok: true, action: "delete", method: { id: m.id, name: m.name } };
        }
        // deno-lint-ignore no-explicit-any
        const upd: Record<string, any> = {};
        if (typeof a.new_name === "string" && a.new_name.trim()) upd.name = a.new_name.trim();
        if (typeof a.is_active === "boolean") upd.is_active = a.is_active;
        if (a.details || a.adjustment) upd.details = applyAdjust({ ...(m.details ?? {}), ...cleanDetails(a.details) });
        const { error } = await admin.from("payment_methods").update(upd).eq("id", m.id).eq("tenant_id", tenantId);
        if (error) return { error: error.message };
        return { ok: true, action: "update", method: { id: m.id, name: upd.name ?? m.name }, adjustment: adjustmentSummary(upd.details ?? m.details) };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    }
    case "manage_shipping_method": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const cfg = await ecommerceConfig(tenantId);
      // deno-lint-ignore no-explicit-any
      const list: any[] = Array.isArray(cfg.shipping_methods) ? [...cfg.shipping_methods] : [];
      const idx = list.findIndex((m) => (a.id && m.id === a.id) || (!a.id && a.name && String(m.name).toLowerCase() === String(a.name).toLowerCase()));
      // deno-lint-ignore no-explicit-any
      const apply = (m: any) => {
        if (typeof a.new_name === "string" && a.new_name.trim()) m.name = a.new_name.trim();
        if (a.type) m.type = a.type;
        if (a.fee !== undefined) m.fee = Math.max(Number(a.fee) || 0, 0);
        if (typeof a.instructions === "string") m.instructions = a.instructions;
        if (typeof a.address === "string") m.address = a.address || null;
        if (typeof a.is_active === "boolean") m.isActive = a.is_active;
        if (typeof a.request_address === "boolean") m.requestCustomerAddress = a.request_address;
        return m;
      };
      let target;
      if (a.action === "create") {
        const name = String(a.name ?? "").trim();
        if (!name) return { error: "Falta el nombre del método de envío" };
        const type = a.type ?? "delivery";
        target = apply({
          id: crypto.randomUUID(), name, type, fee: 0, lat: null, lng: null, address: null, instructions: "",
          isActive: true, isDefault: list.length === 0, position: list.length, requestCustomerAddress: type !== "pickup",
        });
        list.push(target);
      } else {
        if (idx < 0) return { error: "No encontré ese método de envío", methods: list.map((m) => ({ id: m.id, name: m.name })) };
        if (a.action === "delete") {
          target = list.splice(idx, 1)[0];
          if (target.isDefault && list.length) list[0].isDefault = true;
        } else {
          target = apply(list[idx]);
        }
      }
      if (a.is_default && a.action !== "delete") for (const m of list) m.isDefault = m === target;
      list.forEach((m, i) => (m.position = i));
      const err = await patchEcommerceConfig(tenantId, { shipping_methods: list });
      if (err) return { error: err };
      return { ok: true, action: a.action, method: { id: target.id, name: target.name, type: target.type, fee: target.fee } };
    }
    case "list_customers": {
      const limit = Math.min(Math.max(Number(a.limit) || 10, 1), 20);
      let q = admin.from("customers").select("id, name, nickname, phone, email, address, notes, birthday, created_at")
        .eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(limit);
      const term = String(a.query ?? "").trim().replace(/[%,()]/g, "");
      if (term) {
        const digitsOnly = term.replace(/\D/g, "");
        const ors = [`name.ilike.%${term}%`, `nickname.ilike.%${term}%`];
        if (digitsOnly.length >= 4) ors.push(`phone.ilike.%${digitsOnly}%`);
        q = q.or(ors.join(","));
      }
      const { data, error } = await q;
      if (error) return { error: error.message };
      const customers = [];
      for (const c of data ?? []) {
        const tail = (c.phone ?? "").replace(/\D/g, "").slice(-8);
        const { data: orders } = tail.length >= 7
          ? await admin.from("orders").select("total_usd, status, created_at").eq("tenant_id", tenantId)
            .ilike("phone", `%${tail}`).neq("status", "cancelled").order("created_at", { ascending: false }).limit(200)
          : { data: [] };
        customers.push({
          ...c,
          orders: orders?.length ?? 0,
          spent_usd: Math.round((orders ?? []).reduce((acc, o) => acc + (Number(o.total_usd) || 0), 0) * 100) / 100,
          last_order_at: orders?.[0]?.created_at ?? null,
        });
      }
      return { customers, clients_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/clients` : undefined };
    }
    case "get_metrics": {
      const days = Math.min(Math.max(Number(a.days) || 30, 1), 365);
      // Medianoche de Caracas (UTC-4) como inicio de "hoy".
      const now = new Date();
      const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 4));
      if (todayStart > now) todayStart.setUTCDate(todayStart.getUTCDate() - 1);
      const start = new Date(todayStart.getTime() - (days - 1) * 86400_000);
      const source = ["pos", "public", "manual"].includes(a.source) ? a.source : null;
      const { data: metrics, error } = await admin.rpc("order_metrics", {
        p_tenant_id: tenantId, p_start: start.toISOString(), p_end: now.toISOString(),
        p_today_start: todayStart.toISOString(), p_source: source,
      });
      if (error) return { error: error.message };
      let q = admin.from("orders").select("products").eq("tenant_id", tenantId).eq("status", "completed")
        .gte("created_at", start.toISOString()).limit(2000);
      if (source) q = q.eq("source", source);
      const { data: rows } = await q;
      const top = new Map<string, { name: string; quantity: number; total: number }>();
      for (const o of rows ?? []) {
        // deno-lint-ignore no-explicit-any
        for (const it of (o.products ?? []) as any[]) {
          const key = String(it.productId ?? it.name);
          const cur = top.get(key) ?? { name: it.name, quantity: 0, total: 0 };
          cur.quantity += Number(it.quantity) || 0;
          cur.total += Number(it.total) || 0;
          top.set(key, cur);
        }
      }
      const topProducts = [...top.values()].sort((x, y) => y.quantity - x.quantity).slice(0, 5);
      return { days, from: start.toISOString(), metrics, top_products: topProducts };
    }
    case "list_expenses": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "view"))) return { error: "No tienes permiso para ver los gastos." };
      const stages = await expenseStages(tenantId);
      let q = admin.from("tenant_expenses").select(EXPENSE_COLS).eq("tenant_id", tenantId)
        .order("issue_date", { ascending: false }).limit(200);
      if (a.overdue_only) {
        q = q.eq("status", "pending").not("due_date", "is", null).lt("due_date", caracasToday());
      } else {
        const month = /^\d{4}-\d{2}$/.test(String(a.month ?? "")) ? String(a.month) : caracasToday().slice(0, 7);
        const [y, m] = month.split("-").map(Number);
        const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
        q = q.gte("issue_date", `${month}-01`).lt("issue_date", `${next}-01`);
        if (a.status) {
          const r = resolveExpenseStatus(a.status, stages);
          if (!r) return { error: `Estado inválido. Los estados de la tienda son: ${statusNames(stages)}` };
          q = q.eq("status", r.status);
          if (r.stage_id) q = q.eq("stage_id", r.stage_id);
        }
      }
      const term = String(a.query ?? "").trim().replace(/[%,()]/g, "");
      if (term) q = q.or(`supplier.ilike.%${term}%,description.ilike.%${term}%,invoice_number.ilike.%${term}%`);
      const { data, error } = await q;
      if (error) return { error: error.message };
      const totals: Record<string, { total: number; paid: number; pending: number }> = {};
      for (const e of data ?? []) {
        const t = totals[e.currency] ??= { total: 0, paid: 0, pending: 0 };
        const n = Number(e.amount) || 0;
        const abono = e.status === "paid" ? n : Math.min(n, Number(e.paid_amount) || 0);
        t.total += n;
        t.paid += abono;
        t.pending += n - abono;
      }
      for (const t of Object.values(totals)) for (const k of ["total", "paid", "pending"] as const) t[k] = Math.round(t[k] * 100) / 100;
      return {
        expenses: (data ?? []).map((e) => ({
          ...e, stage_id: undefined, state: expenseStateLabel(e, stages),
          remaining: e.status === "paid" ? 0 : Math.round((Number(e.amount) - Number(e.paid_amount || 0)) * 100) / 100,
          attachments: (e.attachments ?? []).length, overdue: e.status === "pending" && !!e.due_date && e.due_date < caracasToday(),
        })),
        totals_by_currency: totals,
        statuses: statusNames(stages),
        expenses_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/expenses` : undefined,
      };
    }
    case "create_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "create"))) return { error: "No tienes permiso para registrar gastos." };
      const stages = await expenseStages(tenantId);
      const { patch, error: invalid } = expenseFields({ status: "paid", ...a }, stages);
      if (invalid) return { error: invalid };
      if (!patch.supplier) return { error: "Falta el proveedor" };
      if (patch.amount === undefined) return { error: "Falta el monto" };
      if (patch.status === "paid") { patch.due_date = null; patch.paid_amount = 0; }
      if (Number(patch.paid_amount ?? 0) > Number(patch.amount)) return { error: "Lo abonado no puede ser mayor que el monto" };
      const row = {
        tenant_id: tenantId, category: "mercancia", currency: await storeCurrency(tenantId),
        issue_date: caracasToday(), ...patch, attachments: expenseAttachments(a, ctx),
      };
      const { data, error } = await admin.from("tenant_expenses").insert(row).select(EXPENSE_COLS).single();
      if (error) return { error: error.message };
      return { ok: true, expense: { ...data, state: expenseStateLabel(data, stages) }, expenses_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/expenses` : undefined };
    }
    case "update_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "edit"))) return { error: "No tienes permiso para editar gastos." };
      const { data: current } = await admin.from("tenant_expenses").select("id, status, stage_id, amount, paid_amount, attachments")
        .eq("tenant_id", tenantId).eq("id", String(a.id)).maybeSingle();
      if (!current) return { error: "No encontré ese gasto" };
      const stages = await expenseStages(tenantId);
      const { patch, error: invalid } = expenseFields(a, stages);
      if (invalid) return { error: invalid };
      // Abonos: add_payment suma; si con eso se completa el monto, queda pagada.
      if (a.add_payment !== undefined) {
        const n = Math.round(Number(a.add_payment) * 100) / 100;
        if (!(n > 0)) return { error: "El abono debe ser un número positivo" };
        patch.paid_amount = Math.round((Number(current.paid_amount || 0) + n) * 100) / 100;
      }
      const amount = Number(patch.amount ?? current.amount);
      if (patch.paid_amount !== undefined && Number(patch.paid_amount) >= amount && (patch.status ?? current.status) === "pending") {
        patch.status = "paid";
        patch.stage_id = null;
        patch.paid_at = a.paid_at ?? caracasToday();
      }
      if ((patch.status ?? current.status) === "paid") { if (patch.status !== undefined || patch.paid_amount !== undefined) patch.paid_amount = 0; }
      else if (Number(patch.paid_amount ?? current.paid_amount ?? 0) > amount) return { error: "Lo abonado no puede ser mayor que el monto" };
      if (a.attach_pending_photos || a.photo_numbers || a.attachment_urls) patch.attachments = expenseAttachments(a, ctx, current.attachments ?? []);
      if (!Object.keys(patch).length) return { error: "No hay cambios" };
      const { data, error } = await admin.from("tenant_expenses").update(patch)
        .eq("tenant_id", tenantId).eq("id", current.id).select(EXPENSE_COLS).single();
      if (error) return { error: error.message };
      return { ok: true, expense: { ...data, state: expenseStateLabel(data, stages) }, from_status: current.status };
    }
    case "delete_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "delete"))) return { error: "No tienes permiso para eliminar gastos." };
      const { data, error } = await admin.from("tenant_expenses").delete()
        .eq("tenant_id", tenantId).eq("id", String(a.id)).select("id, supplier, amount, currency");
      if (error) return { error: error.message };
      if (!data?.length) return { error: "No encontré ese gasto" };
      return { ok: true, deleted: data[0] };
    }
    default:
      return { error: `Tool desconocida: ${name}` };
  }
}
