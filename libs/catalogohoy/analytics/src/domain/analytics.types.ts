export interface TimeSeriesPoint {
  x: number; // timestamp ms
  y: number;
}

export interface ChartSeries {
  name: string;
  data: TimeSeriesPoint[] | number[];
}

export interface SparklineMetric {
  amount: number;
  labels: string[];
  series: ChartSeries[];
}

export interface DonutMetric {
  uniqueVisitors: number;
  series: number[];
  labels: string[];
}

export interface ActiveHoursData {
  /** 7×24 matrix — dayIndex: 0=Dom, 1=Lun, …, 6=Sáb; innerIndex: hour 0-23 */
  byPageViews: number[][];
  byUniqueUsers: number[][];
}

export type PageViewsPeriod = 'today' | 'one-month' | 'one-year';

export interface AnalyticsData {
  pageViews: {
    series: Record<PageViewsPeriod, ChartSeries[]>;
  };
  sessions: SparklineMetric;
  pageViewsMetric: SparklineMetric;
  users: SparklineMetric;
  activeHours: ActiveHoursData;
  browser: DonutMetric;
  os: DonutMetric;
  device: DonutMetric;
  language: DonutMetric;
  /** Mismos conteos de los 30 días anteriores (para la variación). Opcional:
   *  versiones viejas de la edge function no lo mandan. */
  previous?: { pageviews: number; sessions: number; uniqueUsers: number } | null;
  /** Fichas de producto más abiertas en el catálogo (últimos 30 días). */
  topViewedProducts?: TopViewedProduct[];
  /** Origen de las visitas: utm_source o dominio que refirió ($direct = directo). */
  sources?: { source: string; uniqueUsers: number }[];
  /** Periodo que usó la función ([from, to), ISO). Si falta, la función es
   *  vieja y todo es de los últimos 30 días aunque se haya pedido otro. */
  range?: { from: string; to: string };
  /** Visitas por día dentro del periodo pedido. */
  rangeDays?: TimeSeriesPoint[] | null;
}

/** Periodo pedido a la función ([start, end) ISO). */
export interface AnalyticsRange {
  start: string;
  end: string;
}

export interface TopViewedProduct {
  productId: string;
  name: string;
  views: number;
  uniqueUsers: number;
}
