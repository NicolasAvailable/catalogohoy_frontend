// =============================================================================
// Varias cuentas por canal en la bandeja (2026-12-07).
// Cada chat guarda en `chats.channel_account_id` el id de la cuenta por donde
// llegó (WhatsApp: phone_number_id · IG/TikTok/FB: social_accounts.external_
// account_id). Las funciones de envío responden SIEMPRE por esa cuenta. Si el
// chat no tiene cuenta, o la cuenta no tiene fila propia (número de Avisos de la
// plataforma, "solo recepción"), se usa la cuenta PRINCIPAL del canal: la
// activa más antigua. Antes se hacía `.maybeSingle()` sobre "la" cuenta activa,
// que falla en cuanto la tienda conecta una segunda.
// =============================================================================

// deno-lint-ignore no-explicit-any
type Admin = any;

export type SocialChannel = "instagram" | "tiktok" | "messenger";

/** Cuenta de WhatsApp para responder un chat (phone_number_id + token). */
export async function pickWhatsappAccount<T = Record<string, unknown>>(
  admin: Admin,
  tenantId: number,
  accountKey: string | null | undefined,
  select = "phone_number_id, access_token",
): Promise<T | null> {
  if (accountKey) {
    const { data } = await admin
      .from("whatsapp_accounts")
      .select(select)
      .eq("tenant_id", tenantId)
      .eq("phone_number_id", accountKey)
      .eq("status", "active")
      .maybeSingle();
    if (data) return data as T;
  }
  const { data } = await admin
    .from("whatsapp_accounts")
    .select(select)
    .eq("tenant_id", tenantId)
    .eq("status", "active")
    .not("phone_number_id", "is", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);
  return ((data ?? [])[0] as T) ?? null;
}

/** Cuenta de IG / TikTok / página de FB para responder un chat o comentario. */
export async function pickSocialAccount<T = Record<string, unknown>>(
  admin: Admin,
  tenantId: number,
  channel: SocialChannel,
  accountKey: string | null | undefined,
  select = "external_account_id, access_token",
): Promise<T | null> {
  if (accountKey) {
    const { data } = await admin
      .from("social_accounts")
      .select(select)
      .eq("tenant_id", tenantId)
      .eq("channel", channel)
      .eq("external_account_id", accountKey)
      .eq("status", "active")
      .maybeSingle();
    if (data) return data as T;
  }
  const { data } = await admin
    .from("social_accounts")
    .select(select)
    .eq("tenant_id", tenantId)
    .eq("channel", channel)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);
  return ((data ?? [])[0] as T) ?? null;
}

/**
 * Tope de cuentas por canal al CONECTAR una cuenta nueva. Devuelve:
 *  - "ok": hay cupo (o la cuenta ya existía activa en la tienda → reconexión).
 *  - "replace": el tope es 1 y ya hay otra activa → se desactivan las otras
 *    (comportamiento de antes: cambiar de número/cuenta sigue funcionando).
 *  - { limit }: el tope es >1 y está lleno → rechazar con mensaje claro.
 */
export async function checkAccountLimit(
  admin: Admin,
  tenantId: number,
  channel: "whatsapp" | SocialChannel,
  accountKey: string,
): Promise<"ok" | "replace" | { limit: number }> {
  const { data: lim } = await admin.rpc("inbox_accounts_limit", { p_tenant: tenantId });
  const limit = Number(lim) > 0 ? Number(lim) : 1;
  let others: string[] = [];
  if (channel === "whatsapp") {
    const { data } = await admin
      .from("whatsapp_accounts")
      .select("phone_number_id")
      .eq("tenant_id", tenantId)
      .eq("status", "active");
    others = (data ?? []).map((r: { phone_number_id: string }) => r.phone_number_id);
  } else {
    const { data } = await admin
      .from("social_accounts")
      .select("external_account_id")
      .eq("tenant_id", tenantId)
      .eq("channel", channel)
      .eq("status", "active");
    others = (data ?? []).map((r: { external_account_id: string }) => r.external_account_id);
  }
  others = others.filter((k) => k && k !== accountKey);
  if (others.length < limit) return "ok";
  if (limit === 1) return "replace";
  return { limit };
}
