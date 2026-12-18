// =============================================================================
// Calendly para Otto: ver horarios libres y agendar reuniones.
//
// Usa un Personal Access Token de Calendly (secreto `CALENDLY_TOKEN`), de la
// cuenta cuyo evento se agenda. El evento sale de `CALENDLY_EVENT_TYPE` (URI
// https://api.calendly.com/event_types/… o el slug del enlace, p. ej.
// "demo-catalogohoy"); si no está, el primer evento activo cuyo nombre tenga
// "Demo". Sin token, las herramientas no se le ofrecen a Otto.
//
// API: GET /event_type_available_times (rango de hasta 7 días por llamada) y
// POST /invitees (Scheduling API; en el plan gratis, 5 reservas por día).
// Calendly manda la invitación por correo como si el cliente la hubiera
// reservado desde el enlace.
// =============================================================================

const API = "https://api.calendly.com";
const TOKEN = Deno.env.get("CALENDLY_TOKEN") ?? "";
const EVENT_SETTING = (Deno.env.get("CALENDLY_EVENT_TYPE") ?? "").trim();

export const calendlyEnabled = () => !!TOKEN;

type EventType = {
  uri: string;
  name: string;
  slug: string;
  duration: number;
  scheduling_url: string;
  locations: { kind: string; location?: string }[] | null;
};

async function api(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) console.error("[calendly]", res.status, path.slice(0, 80), JSON.stringify(data)?.slice(0, 400));
  return { ok: res.ok, status: res.status, data };
}

let eventMem: { ev: EventType; at: number } | null = null;
/** Evento a agendar (caché 10 min). */
export async function eventType(): Promise<EventType | null> {
  if (eventMem && Date.now() - eventMem.at < 600_000) return eventMem.ev;
  let ev: EventType | null = null;
  if (EVENT_SETTING.startsWith("https://api.calendly.com/")) {
    const r = await api(EVENT_SETTING);
    ev = r.ok ? r.data?.resource : null;
  } else {
    const me = await api("/users/me");
    const user = me.data?.resource?.uri;
    if (!user) return null;
    const list = await api(`/event_types?user=${encodeURIComponent(user)}&active=true&count=100`);
    const all: EventType[] = list.data?.collection ?? [];
    ev = (EVENT_SETTING ? all.find((e) => e.slug === EVENT_SETTING || e.scheduling_url?.endsWith(`/${EVENT_SETTING}`)) : null) ??
      all.find((e) => /demo/i.test(e.name)) ?? all[0] ?? null;
  }
  if (ev) eventMem = { ev, at: Date.now() };
  return ev;
}

const fmtDay = (d: Date, tz: string) =>
  d.toLocaleDateString("es", { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
const fmtTime = (d: Date, tz: string) =>
  d.toLocaleTimeString("es", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true });
const TZ_COUNTRY: Record<string, string> = {
  "America/Caracas": "Venezuela", "America/Bogota": "Colombia", "America/Mexico_City": "México (Ciudad de México)",
  "America/Lima": "Perú", "America/Santiago": "Chile", "America/Argentina/Buenos_Aires": "Argentina",
  "Europe/Madrid": "España (Madrid)", "America/Guayaquil": "Ecuador", "America/Panama": "Panamá",
  "America/Costa_Rica": "Costa Rica", "America/Guatemala": "Guatemala", "America/El_Salvador": "El Salvador",
  "America/Tegucigalpa": "Honduras", "America/Managua": "Nicaragua", "America/La_Paz": "Bolivia",
  "America/Asuncion": "Paraguay", "America/Montevideo": "Uruguay", "America/Sao_Paulo": "Brasil (São Paulo)",
  "America/Santo_Domingo": "República Dominicana", "America/Puerto_Rico": "Puerto Rico",
  "America/New_York": "Nueva York (EE. UU. este)",
};
/** "hora de Venezuela", "hora de Colombia"… (o la ciudad de la zona IANA). */
export const tzLabel = (tz: string) =>
  `hora de ${TZ_COUNTRY[tz] ?? tz.split("/").pop()!.replace(/_/g, " ")}`;
export const validTz = (tz: unknown): string | null => {
  try {
    if (typeof tz !== "string" || !tz) return null;
    new Intl.DateTimeFormat("es", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
};

/** Horarios libres de los próximos `days` días (máx. 14), agrupados por día
 *  en la zona del cliente. Cada horario trae su `start_time` en UTC, que es
 *  el que se pasa para agendar. */
export async function availableTimes(opts: { days?: number; from?: string; timezone: string }) {
  const ev = await eventType();
  if (!ev) return { error: "No se pudo leer el evento de Calendly." };
  const tz = opts.timezone;
  const days = Math.min(Math.max(Number(opts.days) || 7, 1), 14);
  // Calendly no acepta un inicio en el pasado: se arranca un minuto adelante.
  let start = new Date(Date.now() + 60_000);
  if (opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from)) {
    const f = new Date(`${opts.from}T00:00:00Z`);
    if (f > start) start = f;
  }
  const end = new Date(start.getTime() + days * 86_400_000);
  const slots: { start_time: string }[] = [];
  for (let a = start; a < end; a = new Date(a.getTime() + 7 * 86_400_000)) {
    const b = new Date(Math.min(a.getTime() + 7 * 86_400_000, end.getTime()));
    const q = new URLSearchParams({ event_type: ev.uri, start_time: a.toISOString(), end_time: b.toISOString() });
    const r = await api(`/event_type_available_times?${q}`);
    if (!r.ok) return { error: "Calendly no respondió.", enlace: ev.scheduling_url };
    for (const s of r.data?.collection ?? []) if (s.status === "available") slots.push({ start_time: s.start_time });
  }
  const byDay = new Map<string, { hora: string; start_time: string }[]>();
  for (const s of slots) {
    const d = new Date(s.start_time);
    const k = fmtDay(d, tz);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push({ hora: fmtTime(d, tz), start_time: s.start_time });
  }
  return {
    evento: ev.name,
    duracion_min: ev.duration,
    zona_horaria: tz,
    horarios_en: tzLabel(tz),
    nota_zona: `Las horas ya están en ${tzLabel(tz)}. Al ofrecerlas dilo claro (ej. "en ${tzLabel(tz)}").`,
    dias: [...byDay.entries()].slice(0, 10).map(([dia, horarios]) => ({ dia, horarios })),
    enlace: ev.scheduling_url,
    ...(slots.length ? {} : { nota: "No hay horarios libres en esas fechas. Prueba más adelante o manda el enlace." }),
  };
}

const NO_EXTRA = new Set([
  "google_conference", "zoom_conference", "microsoft_teams_conference", "webex_conference",
  "gotomeeting_conference", "inbound_call",
]);
/** Ubicación para la reserva: la primera configurada en el evento. */
function bookingLocation(ev: EventType, phone: string): Record<string, string> | undefined {
  const loc = ev.locations?.[0];
  if (!loc?.kind) return undefined;
  if (NO_EXTRA.has(loc.kind)) return { kind: loc.kind };
  if (loc.kind === "outbound_call") return phone ? { kind: loc.kind, location: `+${phone}` } : undefined;
  if (loc.location) return { kind: loc.kind, location: loc.location };
  return undefined;
}

/** Agenda la reunión. Antes confirma que el horario siga libre. */
export async function book(opts: {
  start_time: string; name: string; email: string; timezone: string; phone: string; note?: string;
}) {
  const ev = await eventType();
  if (!ev) return { error: "No se pudo leer el evento de Calendly." };
  const start = new Date(opts.start_time);
  if (isNaN(start.getTime()) || start.getTime() < Date.now()) return { error: "Horario inválido. Vuelve a consultar los horarios." };
  const email = String(opts.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "El correo no parece válido. Pídeselo de nuevo." };
  const name = String(opts.name ?? "").trim().slice(0, 100);
  if (!name) return { error: "Falta el nombre del cliente." };

  // ¿Sigue libre? (rango corto alrededor del horario pedido)
  const q = new URLSearchParams({
    event_type: ev.uri,
    start_time: new Date(Math.max(start.getTime() - 60_000, Date.now() + 30_000)).toISOString(),
    end_time: new Date(start.getTime() + 60_000).toISOString(),
  });
  const chk = await api(`/event_type_available_times?${q}`);
  const free = (chk.data?.collection ?? []).some((s: any) => s.status === "available" && new Date(s.start_time).getTime() === start.getTime());
  if (chk.ok && !free) return { error: "Ese horario ya no está libre. Consulta los horarios de nuevo y ofrécele otros." };

  const location = bookingLocation(ev, opts.phone);
  const body: Record<string, unknown> = {
    event_type: ev.uri,
    start_time: start.toISOString(),
    invitee: { name, email, timezone: opts.timezone },
    ...(location ? { location } : {}),
  };
  const r = await api("/invitees", { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) {
    const msg = String(r.data?.message ?? r.data?.title ?? "");
    if (r.status === 429 || /limit/i.test(msg)) return { error: "Se llegó al límite de reservas de hoy en Calendly. Mándale el enlace para que reserve él mismo.", enlace: ev.scheduling_url };
    return { error: `Calendly no pudo agendar (${r.status}${msg ? `: ${msg}` : ""}). Mándale el enlace para que reserve él mismo.`, enlace: ev.scheduling_url };
  }
  const inv = r.data?.resource ?? {};
  return {
    ok: true,
    evento: ev.name,
    dia: fmtDay(start, opts.timezone),
    hora: fmtTime(start, opts.timezone),
    zona_horaria: opts.timezone,
    horario_en: tzLabel(opts.timezone),
    correo: email,
    reprogramar: inv.reschedule_url ?? null,
    cancelar: inv.cancel_url ?? null,
    event_uri: inv.event ?? null,
  };
}
