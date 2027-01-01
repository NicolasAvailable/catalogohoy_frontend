import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TenantStore } from '@catalogohoy/tenant';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent, InputTextComponent, ModuleEmptyComponent, SelectComponent, ToggleComponent } from '@ui';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { SkeletonModule } from 'primeng/skeleton';
import {
  AUDIT_ENTITY_ICONS,
  AUDIT_ENTITY_LABELS,
  AUDIT_FIELD_LABELS,
  AuditEntityGroup,
  AuditFieldChange,
  AuditLogEntry,
  AuditLogFilters,
  ORDER_STATUS_LABELS,
} from '../../../domain';
import { AuditLogService } from '../../../infrastructure/audit-log.service';
import { TeamStore } from '../../../infrastructure/team.store';

type Period = 'today' | '7d' | '30d' | 'all';

interface Option<T> {
  label: string;
  value: T;
}

interface ChangeLine {
  label: string;
  from: string | null;
  to: string | null;
}

/** Fila lista para pintar (se calcula una vez por página). */
interface AuditView {
  entry: AuditLogEntry;
  dayKey: string;
  dayLabel: string;
  time: string;
  icon: string;
  typeLabel: string;
  title: string;
  actor: string;
  verb: string;
  reason: string | null;
  stockDelta: number | null;
  changes: ChangeLine[];
}

/** Campos que no se muestran como cambio: ruido técnico o ya resumidos en
 *  la píldora de stock. */
const HIDDEN_FIELDS = new Set([
  'search_blob',
  'stock_applied',
  'auth_user_id',
  'tenant_id',
  'payment_session_id',
  'payment_intent_id',
]);

/** Bitácora del catálogo con buscador y filtros (Equipo → Historial).
 *  Responde "¿qué pasó con este producto / esta orden?": quién lo cambió,
 *  cuándo, desde dónde y, si fue el stock, qué orden lo movió. */
@Component({
  selector: 'lib-audit-log-panel',
  standalone: true,
  imports: [
    FormsModule,
    TranslocoPipe,
    IconComponent,
    ModuleEmptyComponent,
    InputTextComponent,
    SelectComponent,
    ToggleComponent,
    PaginatorModule,
    SkeletonModule,
  ],
  templateUrl: './audit-log-panel.html',
})
export class AuditLogPanelComponent implements OnInit {
  private readonly service = inject(AuditLogService);
  private readonly tenantStore = inject(TenantStore);
  private readonly teamStore = inject(TeamStore);
  private readonly destroyRef = inject(DestroyRef);

  /** Abrir ya filtrado (ej. "Ver historial" desde Productos). */
  public readonly initialSearch = input<string | null>(null);
  public readonly initialEntityType = input<string | null>(null);
  public readonly initialEntityId = input<string | null>(null);
  public readonly initialEntityName = input<string | null>(null);

  protected readonly search = signal('');
  protected readonly actor = signal<string | null>(null);
  protected readonly entity = signal<AuditEntityGroup | null>(null);
  protected readonly period = signal<Period>('all');
  protected readonly stockOnly = signal(false);
  /** Registro puntual (historial de un producto). */
  protected readonly focus = signal<{ type: string; id: string; name: string } | null>(null);

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(true);
  /** users.id → nombre, para el cambio de responsable de una orden. */
  private readonly peopleNames = signal<Record<string, string>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly rows = signal<AuditView[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly actorEmails = signal<string[]>([]);

  protected readonly entityOptions: Option<AuditEntityGroup>[] = [
    { label: 'Productos', value: 'products' },
    { label: 'Órdenes', value: 'orders' },
    { label: 'Categorías', value: 'categories' },
    { label: 'Configuración y otros', value: 'other' },
  ];

  protected readonly periodOptions: Option<Period>[] = [
    { label: 'Todo', value: 'all' },
    { label: 'Hoy', value: 'today' },
    { label: 'Últimos 7 días', value: '7d' },
    { label: 'Últimos 30 días', value: '30d' },
  ];

  /** email → nombre del miembro, para mostrar "Henry" en vez del correo. */
  private readonly memberNames = computed(() => {
    const map = new Map<string, string>();
    for (const m of this.teamStore.members()) {
      const name = [m.userName, m.userLastName].filter(Boolean).join(' ').trim();
      if (name) map.set(m.invitedEmail.toLowerCase(), name);
    }
    return map;
  });

  protected readonly actorOptions = computed<Option<string>[]>(() => [
    ...this.actorEmails().map((email) => ({
      label: this.memberNames().get(email) ? `${this.memberNames().get(email)} (${email})` : email,
      value: email,
    })),
    { label: 'Clientes del catálogo', value: 'kind:cliente' },
    { label: 'Sistema', value: 'kind:sistema' },
  ]);

  protected readonly hasFilters = computed(
    () =>
      !!this.search().trim() ||
      !!this.actor() ||
      !!this.entity() ||
      this.period() !== 'all' ||
      this.stockOnly() ||
      !!this.focus()
  );

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private requestSeq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    const id = this.initialEntityId();
    const type = this.initialEntityType();
    if (id && type) {
      this.focus.set({ type, id, name: this.initialEntityName() ?? '' });
    } else if (this.initialSearch()) {
      this.search.set(this.initialSearch() ?? '');
    }

    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      (await this.service.getActors(tenantId)).mapRight((emails) =>
        this.actorEmails.set(emails)
      );
      this.peopleNames.set(await this.service.getPeopleNames(tenantId));
    }
    await this.load();
  }

  // ── Filtros ──────────────────────────────────────────────

  protected onSearchChange(value: string): void {
    this.search.set(value ?? '');
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), 350);
  }

  protected onActorChange(value: string | null): void {
    this.actor.set(value ?? null);
    this.reload();
  }

  protected onEntityChange(value: AuditEntityGroup | null): void {
    this.entity.set(value ?? null);
    this.reload();
  }

  protected onPeriodChange(value: Period | null): void {
    this.period.set(value ?? 'all');
    this.reload();
  }

  protected onStockOnlyChange(value: boolean): void {
    this.stockOnly.set(!!value);
    this.reload();
  }

  /** Ver solo el historial de este producto/orden. */
  protected focusOn(view: AuditView): void {
    const { entityType, entityId, entityName } = view.entry;
    if (!entityId) return;
    // Una orden se busca por su número: así salen también los movimientos de
    // stock que hizo (filas de productos con motivo "orden #923: …").
    const orderNumber = entityType === 'orders' ? entityName?.match(/#(\d+)/)?.[1] : null;
    if (orderNumber) {
      this.focus.set(null);
      this.entity.set(null);
      this.search.set(`orden #${orderNumber}`);
      this.reload();
      return;
    }
    this.focus.set({ type: entityType, id: entityId, name: view.title });
    this.search.set('');
    this.reload();
  }

  protected clearFocus(): void {
    this.focus.set(null);
    this.reload();
  }

  protected clearFilters(): void {
    this.search.set('');
    this.actor.set(null);
    this.entity.set(null);
    this.period.set('all');
    this.stockOnly.set(false);
    this.focus.set(null);
    this.reload();
  }

  protected async onPageChange(event: PaginatorState): Promise<void> {
    const size = event.rows ?? 20;
    this.pageSize.set(size);
    this.page.set(Math.floor((event.first ?? 0) / size) + 1);
    await this.load();
  }

  private reload(): void {
    this.page.set(1);
    void this.load();
  }

  private buildFilters(): AuditLogFilters {
    const focus = this.focus();
    return {
      search: this.search(),
      actor: this.actor(),
      entity: focus ? null : this.entity(),
      entityType: focus?.type ?? null,
      entityId: focus?.id ?? null,
      since: this.sinceFor(this.period()),
      stockOnly: this.stockOnly(),
    };
  }

  private sinceFor(period: Period): string | null {
    if (period === 'all') return null;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    if (period === '7d') d.setDate(d.getDate() - 6);
    if (period === '30d') d.setDate(d.getDate() - 29);
    return d.toISOString();
  }

  private async load(): Promise<void> {
    const seq = ++this.requestSeq;
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;

    this.loading.set(true);
    this.error.set(null);
    const result = await this.service.getPage(
      tenantId,
      this.buildFilters(),
      this.page(),
      this.pageSize()
    );
    // Una respuesta vieja (el usuario siguió escribiendo) no pisa la nueva.
    if (seq !== this.requestSeq) return;

    result
      .mapRight(({ entries, totalCount }) => {
        this.rows.set(entries.map((e) => this.toView(e)));
        this.totalCount.set(totalCount);
      })
      .mapLeft((err) => {
        this.rows.set([]);
        this.totalCount.set(0);
        this.error.set(err.message);
      });
    this.loading.set(false);
  }

  // ── Presentación ─────────────────────────────────────────

  protected isNewDay(index: number): boolean {
    const rows = this.rows();
    return index === 0 || rows[index - 1].dayKey !== rows[index].dayKey;
  }

  private toView(entry: AuditLogEntry): AuditView {
    const date = new Date(entry.createdAt);
    const stockDelta =
      entry.entityType === 'products' &&
      entry.stockBefore !== null &&
      entry.stockAfter !== null &&
      entry.stockBefore !== entry.stockAfter
        ? entry.stockAfter - entry.stockBefore
        : null;

    return {
      entry,
      dayKey: date.toDateString(),
      dayLabel: this.dayLabel(date),
      time: date.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }),
      icon: AUDIT_ENTITY_ICONS[entry.entityType] ?? 'activity',
      typeLabel: AUDIT_ENTITY_LABELS[entry.entityType] ?? entry.entityType,
      title: this.titleFor(entry),
      actor: this.actorLabel(entry),
      verb: this.verbFor(entry),
      reason: this.humanReason(entry.reason),
      stockDelta,
      changes: this.changeLines(entry, stockDelta !== null),
    };
  }

  private dayLabel(date: Date): string {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Hoy';
    if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
    return date.toLocaleDateString('es', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }

  private titleFor(entry: AuditLogEntry): string {
    if (entry.entityName?.trim()) {
      // "orden #923 · Cliente" → "Orden #923 · Cliente"
      const name = entry.entityName.trim();
      return name.charAt(0).toUpperCase() + name.slice(1);
    }
    return `${AUDIT_ENTITY_LABELS[entry.entityType] ?? entry.entityType} ${entry.entityId ?? ''}`.trim();
  }

  private actorLabel(entry: AuditLogEntry): string {
    if (entry.actorKind === 'cliente') return 'Un cliente del catálogo';
    if (entry.actorKind === 'sistema' || !entry.actorEmail) return 'El sistema';
    const email = entry.actorEmail.toLowerCase();
    return this.memberNames().get(email) ?? email;
  }

  private verbFor(entry: AuditLogEntry): string {
    const kind = (AUDIT_ENTITY_LABELS[entry.entityType] ?? 'registro').toLowerCase();
    if (entry.orderId && entry.entityType === 'products') return 'movió el stock';
    if (entry.event === 'created') return `creó ${this.article(kind)} ${kind}`;
    if (entry.event === 'deleted') return `eliminó ${this.article(kind)} ${kind}`;
    return `editó ${this.article(kind)} ${kind}`;
  }

  private article(kind: string): string {
    return /^(orden|categoría|etiqueta|caja|moneda|configuración)/.test(kind) ? 'la' : 'el';
  }

  /** "orden #844: pending → credit [Revisión]" → "Orden #844: Pendiente → A crédito (Revisión)". */
  private humanReason(reason: string | null): string | null {
    if (!reason) return null;
    let text = reason
      .replace(/\b(pending|credit|completed|cancelled)\b/g, (s) => ORDER_STATUS_LABELS[s] ?? s)
      .replace(/productos editados/g, 'se editaron los productos')
      .replace(/\[([^\]]+)\]/g, '($1)');
    // El estado entre paréntesis tras "se editaron los productos" es ruido.
    text = text.replace(/se editaron los productos \((Pendiente|A crédito|Completada|Cancelada)\)/, 'se editaron los productos');
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  private changeLines(entry: AuditLogEntry, hasStockPill: boolean): ChangeLine[] {
    if (entry.event !== 'updated' || !Array.isArray(entry.changes)) return [];
    const lines: ChangeLine[] = [];
    for (const change of entry.changes as AuditFieldChange[]) {
      if (HIDDEN_FIELDS.has(change.field)) continue;
      // El stock (también el de tallas/variantes) ya va en la píldora.
      if (hasStockPill && ['stock', 'variants', 'sizes'].includes(change.field)) continue;
      if (entry.orderId && entry.entityType === 'products') continue;
      const label = AUDIT_FIELD_LABELS[change.field] ?? change.field.replace(/_/g, ' ');
      if (this.isComplex(change.from) || this.isComplex(change.to)) {
        lines.push({ label, from: null, to: null });
      } else {
        lines.push({
          label,
          from: this.formatValue(change.field, change.from),
          to: this.formatValue(change.field, change.to),
        });
      }
    }
    return lines;
  }

  private isComplex(value: unknown): boolean {
    return value !== null && typeof value === 'object';
  }

  private formatValue(field: string, value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    if (field === 'assigned_user_id') {
      return this.peopleNames()[String(value)] ?? 'Persona que ya no está en el equipo';
    }
    if ((field === 'status' || field === 'base_status') && typeof value === 'string') {
      return ORDER_STATUS_LABELS[value] ?? value;
    }
    const text = String(value);
    return text.length > 80 ? `${text.slice(0, 77)}…` : text;
  }
}
