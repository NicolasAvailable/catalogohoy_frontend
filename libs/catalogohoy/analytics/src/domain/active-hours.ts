/** PostHog devuelve las horas activas como matriz 7×24 en UTC (fila 0 = domingo).
 *  La corre `offsetHours` (p. ej. -4 para UTC-4), pasando de día cuando cruza
 *  la medianoche. */
export function shiftHourMatrix(utc: number[][], offsetHours: number): number[][] {
  const out: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const v = utc[day]?.[hour] ?? 0;
      if (!v) continue;
      const shifted = hour + offsetHours;
      const h = ((shifted % 24) + 24) % 24;
      const d = (day + Math.floor(shifted / 24) + 7) % 7;
      out[d][h] += v;
    }
  }
  return out;
}

/** Diferencia en horas entre la hora local del navegador y UTC (UTC-4 → -4). */
export function localUtcOffsetHours(date = new Date()): number {
  return -Math.round(date.getTimezoneOffset() / 60);
}
