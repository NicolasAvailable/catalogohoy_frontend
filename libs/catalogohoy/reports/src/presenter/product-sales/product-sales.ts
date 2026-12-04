import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { EcommerceConfigStore, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import {
  buildProductSales,
  defaultProfitStatusKeys,
  filterOrdersByStatusKeys,
  Order,
  OrderStageStore,
  OrderStatusKey,
  OrderStore,
  ProductSalesSummary,
  SalesCatalogProduct,
  statusKeyOf,
} from '@catalogohoy/order';
import { TenantStore } from '@catalogohoy/tenant';
import { matchesSearch } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { ButtonComponent, DatepickerComponent, IconComponent } from '@ui';
import { resolvePresetRange } from '../../domain';
import { ProductSalesService } from '../../infrastructure';

type PeriodPreset = 'last_30_days' | 'last_90_days' | 'current_month' | 'previous_month' | 'last_365_days' | 'custom';

const PERIOD_PRESETS: { key: PeriodPreset; label: string }[] = [
  { key: 'last_30_days', label: 'Últimos 30 días' },
  { key: 'last_90_days', label: 'Últimos 90 días' },
  { key: 'current_month', label: 'Este mes' },
  { key: 'previous_month', label: 'Mes pasado' },
  { key: 'last_365_days', label: 'Último año' },
  { key: 'custom', label: 'Personalizado' },
];

/**
 * Reportes → Ventas por producto (pedido Motofox, 2026-12-04): todos los
 * productos vendidos en el periodo y, al elegir uno, a quién se le vendió, en
 * qué orden y cuántas unidades. A diferencia de los reportes guardados, se
 * calcula en vivo desde las órdenes. Las líneas escritas a mano que calzan con
 * un producto del catálogo se suman a ese producto (ver `buildProductSales`).
 */
@Component({
  selector: 'lib-report-product-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslocoPipe, ButtonComponent, DatepickerComponent, IconComponent],
  templateUrl: './product-sales.html',
})
export default class ReportProductSalesComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly orderStore = inject(OrderStore);
  private readonly stageStore = inject(OrderStageStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly service = inject(ProductSalesService);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly configStore = inject(EcommerceConfigStore);
  private readonly toast = inject(ToastService);

  public readonly presets = PERIOD_PRESETS;
  public readonly preset = signal<PeriodPreset>('last_90_days');
  public readonly customStart = signal<Date | null>(null);
  public readonly customEnd = signal<Date | null>(null);

  public readonly isLoading = signal(true);
  public readonly orders = signal<Order[]>([]);
  public readonly catalog = signal<SalesCatalogProduct[]>([]);
  public readonly search = signal('');
  public readonly selectedKey = signal<string | null>(null);
  /** null = por defecto: todos los estados que cuentan como venta. */
  public readonly statusSelection = signal<OrderStatusKey[] | null>(null);

  public readonly cs = computed(
    () => this.tenantCurrency.displaySymbol() || this.configStore.config()?.currencySymbol || '$'
  );

  public readonly statusKeys = computed<OrderStatusKey[]>(() => {
    const defs = this.stageStore.defs();
    const picked = this.statusSelection();
    if (!picked) return defaultProfitStatusKeys(defs);
    const existing = new Set(defs.map((d) => d.key));
    return picked.filter((k) => existing.has(k));
  });

  /** Chips de estado con cuántas órdenes del periodo tiene cada uno. */
  public readonly statusChips = computed(() => {
    const defs = this.stageStore.defs();
    const counts = new Map<string, number>();
    for (const o of this.orders()) {
      const k = statusKeyOf(o, defs);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const selected = new Set(this.statusKeys());
    return defs
      .filter((d) => !d.hidden || counts.has(d.key))
      .map((d) => ({ key: d.key, label: d.label, color: d.color, count: counts.get(d.key) ?? 0, selected: selected.has(d.key) }));
  });

  /** Órdenes del periodo que quedan fuera por su estado (aviso). */
  public readonly excludedOrders = computed(() => {
    const excluded = this.statusChips().filter((c) => !c.selected && c.count > 0);
    return { count: excluded.reduce((n, c) => n + c.count, 0), labels: excluded.map((c) => c.label).join(', ') };
  });

  public readonly products = computed<ProductSalesSummary[]>(() => {
    const defs = this.stageStore.defs();
    const orders = filterOrdersByStatusKeys(this.orders(), this.statusKeys(), defs);
    return buildProductSales(orders, this.catalog(), defs);
  });

  public readonly visibleProducts = computed(() => {
    const term = this.search().trim();
    const list = this.products();
    if (!term) return list;
    return list.filter((p) => matchesSearch(`${p.name} ${p.sku}`, term));
  });

  public readonly selected = computed(() => {
    const key = this.selectedKey();
    return key ? this.products().find((p) => p.key === key) ?? null : null;
  });

  public readonly totals = computed(() => {
    const list = this.visibleProducts();
    return {
      products: list.length,
      units: list.reduce((n, p) => n + p.quantity, 0),
      total: Math.round(list.reduce((n, p) => n + p.total, 0) * 100) / 100,
    };
  });

  async ngOnInit(): Promise<void> {
    const product = this.route.snapshot.queryParamMap.get('product');
    if (product) this.selectedKey.set(product);
    this.stageStore.load();
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      const res = await this.service.getCatalog(tenantId);
      res.fold(
        () => this.toast.error('No se pudo cargar el catálogo' as any),
        (catalog) => this.catalog.set(catalog)
      );
    }
    await this.load();
  }

  public selectPreset(key: PeriodPreset): void {
    this.preset.set(key);
    if (key !== 'custom') this.load();
  }

  public onCustomRangeChange(which: 'start' | 'end', value: Date | null): void {
    (which === 'start' ? this.customStart : this.customEnd).set(value);
    if (this.customStart() && this.customEnd()) this.load();
  }

  public toggleStatus(key: OrderStatusKey): void {
    const current = this.statusKeys();
    this.statusSelection.set(current.includes(key) ? current.filter((k) => k !== key) : [...current, key]);
  }

  public resetStatuses(): void {
    this.statusSelection.set(null);
  }

  public selectProduct(key: string | null): void {
    this.selectedKey.set(key);
    this.router.navigate([], { relativeTo: this.route, queryParams: { product: key }, queryParamsHandling: 'merge', replaceUrl: true });
    if (key) {
      setTimeout(() => document.getElementById('product-sales-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  public openOrder(orderId: number): void {
    this.router.navigate(['/admin/orders'], { queryParams: { order: orderId } });
  }

  public statusOf(key: string): { label: string; color: string } {
    const def = this.stageStore.defs().find((d) => d.key === key);
    return { label: def?.label ?? key, color: def?.color ?? '#9ca3af' };
  }

  public goBack(): void {
    this.router.navigate(['/admin/reports']);
  }

  public async downloadExcel(): Promise<void> {
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const sheets = this.excelSheets();
      for (const s of sheets) {
        const ws = XLSX.utils.aoa_to_sheet(s.rows);
        ws['!cols'] = (s.rows[0] ?? []).map((_, i) => ({
          wch: Math.min(45, Math.max(10, ...s.rows.map((r) => String(r[i] ?? '').length)) + 2),
        }));
        XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
      }
      const sel = this.selected();
      const base = (sel ? `ventas-${sel.name}` : 'ventas-por-producto')
        .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
      XLSX.writeFile(wb, `${base || 'ventas-por-producto'}.xlsx`);
    } catch {
      this.toast.error('No se pudo generar el Excel' as any);
    }
  }

  private excelSheets(): { name: string; rows: (string | number)[][] }[] {
    const day = (iso: string) => {
      const d = new Date(iso);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    const sel = this.selected();
    if (sel) {
      return [
        {
          name: 'Órdenes',
          rows: [
            ['Fecha', 'Orden', 'Cliente', 'Teléfono', 'Estado', 'Detalle', 'Cantidad', 'Total', 'Escrito a mano'],
            ...sel.rows.map((r) => [
              day(r.date), r.orderNumber ?? r.orderId, r.customer, r.phone, this.statusOf(r.statusKey).label,
              r.detail, r.quantity, r.total, r.handwritten ? r.lineName ?? 'Sí' : '',
            ]),
          ],
        },
        {
          name: 'Por cliente',
          rows: [
            ['Cliente', 'Teléfono', 'Unidades', 'Total', 'Órdenes', 'Última compra'],
            ...sel.byCustomer.map((c) => [c.customer, c.phone, c.quantity, c.total, c.orders, day(c.last)]),
          ],
        },
      ];
    }
    return [
      {
        name: 'Ventas por producto',
        rows: [
          ['Producto', 'SKU', 'Unidades', 'Total', 'Órdenes', 'Clientes', 'Unidades escritas a mano'],
          ...this.visibleProducts().map((p) => [p.name, p.sku, p.quantity, p.total, p.orders, p.customers, p.handwrittenQuantity]),
        ],
      },
    ];
  }

  private range(): { start: Date; end: Date } | null {
    const now = new Date();
    switch (this.preset()) {
      case 'custom': {
        const s = this.customStart();
        const e = this.customEnd();
        if (!s || !e) return null;
        const start = new Date(s.getFullYear(), s.getMonth(), s.getDate());
        const end = new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59, 59, 999);
        return { start, end };
      }
      case 'last_365_days': {
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        const start = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate() + 1);
        return { start, end };
      }
      default:
        return resolvePresetRange(this.preset() as Exclude<PeriodPreset, 'custom' | 'last_365_days'>, now);
    }
  }

  private loadRequest = 0;
  private async load(): Promise<void> {
    const range = this.range();
    if (!range) return;
    const request = ++this.loadRequest;
    this.isLoading.set(true);
    // fetchOrdersInRange usa [from, to): el fin es el ms siguiente al último.
    const orders = await this.orderStore.fetchOrdersInRange(
      range.start.toISOString(),
      new Date(range.end.getTime() + 1).toISOString()
    );
    if (request !== this.loadRequest) return;
    this.orders.set(orders);
    this.isLoading.set(false);
  }
}
