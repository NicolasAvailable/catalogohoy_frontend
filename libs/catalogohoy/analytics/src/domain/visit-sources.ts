/** Canal legible a partir del `utm_source` o del dominio que refirió la visita. */
export type VisitChannel =
  | 'Instagram'
  | 'Facebook'
  | 'WhatsApp'
  | 'TikTok'
  | 'Google'
  | 'Directo'
  | 'Otros';

const RULES: [RegExp, VisitChannel][] = [
  [/instagram|^ig$|l\.instagram/, 'Instagram'],
  [/facebook|^fb$|fb\.me|m\.facebook|l\.facebook/, 'Facebook'],
  [/whatsapp|wa\.me|^wa$/, 'WhatsApp'],
  [/tiktok/, 'TikTok'],
  [/google|bing|yahoo|duckduckgo/, 'Google'],
];

export function classifyVisitSource(raw: string | null | undefined): VisitChannel {
  const s = (raw ?? '').trim().toLowerCase();
  // Sin referrer, o navegando dentro de un catálogo (*.catalogohoy.com).
  if (!s || s === '$direct' || /(^|\.)catalogohoy\.com$/.test(s)) return 'Directo';
  for (const [re, channel] of RULES) if (re.test(s)) return channel;
  return 'Otros';
}

export const VISIT_CHANNEL_COLORS: Record<VisitChannel, string> = {
  Instagram: '#E1306C',
  Facebook: '#1877F2',
  WhatsApp: '#25D366',
  TikTok: '#111827',
  Google: '#F59E0B',
  Directo: '#6366F1',
  Otros: '#94A3B8',
};

/** Agrupa los orígenes crudos por canal, ordenados de mayor a menor. */
export function groupVisitSources(
  rows: { source: string; uniqueUsers: number }[] | null | undefined
): { label: VisitChannel; users: number; share: number; color: string }[] {
  const byChannel = new Map<VisitChannel, number>();
  for (const r of rows ?? []) {
    const c = classifyVisitSource(r.source);
    byChannel.set(c, (byChannel.get(c) ?? 0) + (Number(r.uniqueUsers) || 0));
  }
  const total = [...byChannel.values()].reduce((a, b) => a + b, 0);
  return [...byChannel.entries()]
    .filter(([, users]) => users > 0)
    .map(([label, users]) => ({
      label,
      users,
      share: total ? (users / total) * 100 : 0,
      color: VISIT_CHANNEL_COLORS[label],
    }))
    .sort((a, b) => b.users - a.users);
}
