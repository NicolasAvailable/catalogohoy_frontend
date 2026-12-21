import { Injectable, signal } from '@angular/core';

/** Presets del selector de periodo de Métricas (Ventas y clientes / Productos). */
export type MetricsPreset = 'today' | 'last_7' | 'last_30' | 'last_90' | 'custom';

export interface MetricsRange {
  /** Inicio del periodo (ISO, inclusivo). */
  start: string;
  /** Fin del periodo (ISO, exclusivo: arranque del día siguiente). */
  end: string;
  /** Medianoche local de hoy (para "Ventas hoy"). */
  todayStart: string;
}

/**
 * Periodo elegido en Métricas. Vive a nivel app para que al pasar de
 * "Ventas y clientes" a "Productos" (dos rutas distintas) se mantenga el mismo
 * rango en vez de volver a "30 días".
 */
@Injectable({ providedIn: 'root' })
export class OrderMetricsPeriodStore {
  readonly preset = signal<MetricsPreset>('last_30');
  readonly customFrom = signal<Date | null>(null);
  readonly customTo = signal<Date | null>(null);

  /** [start, end) + todayStart en la zona horaria local del admin. null si el
   *  periodo es personalizado y falta alguna de las dos fechas. */
  range(): MetricsRange | null {
    const today = startOfDay(new Date());
    let start: Date;
    let end = addDays(today, 1);
    switch (this.preset()) {
      case 'today':
        start = today;
        break;
      case 'last_7':
        start = addDays(today, -6);
        break;
      case 'last_90':
        start = addDays(today, -89);
        break;
      case 'custom': {
        const from = this.customFrom();
        const to = this.customTo();
        if (!from || !to) return null;
        start = startOfDay(from);
        end = addDays(startOfDay(to), 1);
        break;
      }
      case 'last_30':
      default:
        start = addDays(today, -29);
    }
    return { start: start.toISOString(), end: end.toISOString(), todayStart: today.toISOString() };
  }
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
