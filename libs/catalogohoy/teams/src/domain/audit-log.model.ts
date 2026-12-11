/** Bitácora del catálogo (Equipo → Bitácora). Lee `tenant_audit_log`, que un
 *  trigger llena con cada alta, cambio y baja de las tablas del catálogo,
 *  venga de donde venga (panel, dueño, catálogo público, bot, MCP, cron). */

export type AuditActorKind = 'equipo' | 'cliente' | 'sistema';
export type AuditEvent = 'created' | 'updated' | 'deleted';

export interface AuditFieldChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface AuditLogEntry {
  id: number;
  entityType: string;
  entityId: string | null;
  entityName: string | null;
  event: AuditEvent;
  /** updated: solo lo que cambió. created/deleted: la fila completa. */
  changes: AuditFieldChange[] | Record<string, unknown>;
  /** Solo productos: unidades totales (stock + tallas + variantes). */
  stockBefore: number | null;
  stockAfter: number | null;
  actorKind: AuditActorKind;
  actorEmail: string | null;
  source: string | null;
  /** Orden que movió el stock (orders_sync_stock). */
  orderId: number | null;
  /** Ej. "orden #923: productos editados (credit)". */
  reason: string | null;
  createdAt: string;
}

/** Grupos del filtro "Tipo". `other` = todo lo que no es producto, orden o
 *  categoría (configuración, métodos de pago, estados, equipo…). */
export type AuditEntityGroup = 'products' | 'orders' | 'categories' | 'other';

export interface AuditLogFilters {
  /** Busca en el nombre del registro y en el motivo ("#923" encuentra los
   *  movimientos de stock que hizo esa orden). */
  search?: string | null;
  /** Email del miembro, o `kind:cliente` / `kind:sistema`. */
  actor?: string | null;
  entity?: AuditEntityGroup | null;
  /** Historial de un registro puntual (ej. un producto desde el listado). */
  entityType?: string | null;
  entityId?: string | null;
  /** ISO: solo desde esta fecha. */
  since?: string | null;
  /** Solo filas que cambiaron el stock total de un producto. */
  stockOnly?: boolean;
}

export interface AuditLogPage {
  entries: AuditLogEntry[];
  totalCount: number;
}

/** Tablas que agrupa cada opción del filtro "Tipo". */
export const AUDIT_ENTITY_TABLES: Record<Exclude<AuditEntityGroup, 'other'>, string[]> = {
  products: ['products', 'product_categories'],
  orders: ['orders'],
  categories: ['categories'],
};

/** Nombre legible de cada tabla (el trigger anota el nombre de la tabla). */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  products: 'Producto',
  product_categories: 'Producto',
  orders: 'Orden',
  categories: 'Categoría',
  order_stages: 'Estado de orden',
  payment_methods: 'Método de pago',
  customers: 'Cliente',
  customer_tags: 'Etiqueta de cliente',
  sellers: 'Vendedor',
  tenant_ecommerce_config: 'Configuración del catálogo',
  tenants: 'Catálogo',
  tenant_currency_config: 'Moneda',
  tenant_business_hours: 'Horario',
  tenant_expenses: 'Gasto',
  users_tenants: 'Equipo',
  pos_cash_sessions: 'Caja',
  report_templates: 'Reporte',
};

export const AUDIT_ENTITY_ICONS: Record<string, string> = {
  products: 'package',
  product_categories: 'package',
  orders: 'receipt',
  categories: 'tag',
  order_stages: 'clipboard-list',
  payment_methods: 'credit-card',
  customers: 'user',
  sellers: 'user',
  tenant_ecommerce_config: 'store',
  tenants: 'store',
};

/** Columnas (snake_case, como las anota el trigger) → nombre legible. */
export const AUDIT_FIELD_LABELS: Record<string, string> = {
  name: 'nombre',
  description: 'descripción',
  price: 'precio',
  price_promotional: 'precio promocional',
  production_cost: 'costo',
  stock: 'stock',
  sku: 'SKU',
  is_hidden: 'oculto',
  is_sold_out: 'agotado',
  is_sized: 'tiene tallas',
  is_variant: 'tiene variantes',
  sell_base: 'vende el producto base',
  sizes: 'tallas',
  variants: 'variantes',
  photos: 'fotos',
  addons: 'adicionales',
  position: 'posición',
  is_wholesale: 'venta al mayor',
  wholesale_tiers: 'escalas al mayor',
  status: 'estado',
  stage_id: 'etapa',
  products: 'productos',
  total_usd: 'total',
  total_bs: 'total Bs',
  phone: 'teléfono',
  comments: 'comentarios',
  internal_comments: 'comentarios internos',
  payment_method: 'método de pago',
  shipping_address: 'dirección',
  shipping_method: 'envío',
  discount_amount: 'descuento',
  seller_id: 'vendedor',
  assigned_user_id: 'responsable',
  payments: 'pagos',
  stock_applied: 'stock descontado',
  label: 'nombre',
  base_status: 'comportamiento',
  is_hidden_stage: 'oculto',
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  credit: 'A crédito',
  completed: 'Completada',
  cancelled: 'Cancelada',
};
