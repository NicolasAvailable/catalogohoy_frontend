import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { isNativeApp } from '@catalogohoy/core';
import {
  CustomerSignupTourComponent,
  SUPPORTED_COUNTRIES,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import { isCustomerToolsLocked, PlanStore } from '@catalogohoy/plan';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { ToastService } from '@shared/infrastructure';
import {
  BadgeComponent,
  ButtonComponent,
  CheckboxComponent,
  ConfirmDialogComponent,
  DialogComponent,
  EmptyListComponent,
  IconComponent,
  InputSearchComponent,
  SelectComponent,
  TooltipDirective, ModuleEmptyComponent } from '@ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { debounceTime, distinctUntilChanged, Subject, Subscription } from 'rxjs';
import { Client } from '../../../domain/client.model';
import { ClientImportPlan, planClientImport } from '../../../domain/client-excel';
import { ClientBackupService } from '../../../infrastructure/client-backup.service';
import { ClientExcelService } from '../../../infrastructure/client-excel.service';
import { ClientRealtimeService } from '../../../infrastructure/client-realtime.service';
import { CustomerSignupSettingService } from '../../../infrastructure/customer-signup-setting.service';
import { ClientStore } from '../../../infrastructure/client.store';
import { ClientBackupsDialogComponent } from '../../components/client-backups-dialog/client-backups-dialog';
import { ClientFormDialogComponent } from '../../components/client-form-dialog/client-form-dialog';
import { ClientRowTagsComponent } from '../../components/client-row-tags/client-row-tags';
import { ClientTagCreateRowComponent } from '../../components/client-tag-create-row/client-tag-create-row';

@Component({
  selector: 'lib-client-list',
  standalone: true,
  imports: [ModuleEmptyComponent,
    CommonModule,
    FormsModule,
    IconComponent,
    EmptyListComponent,
    InputSearchComponent,
    ButtonComponent,
    CheckboxComponent,
    BadgeComponent,
    DialogComponent,
    ConfirmDialogComponent,
    SelectComponent,
    CustomerSignupTourComponent,
    ClientBackupsDialogComponent,
    ClientFormDialogComponent,
    ClientTagCreateRowComponent,
    ClientRowTagsComponent,
    PaginatorModule,
    TranslocoPipe,
    TooltipDirective,
  ],
  templateUrl: './client-list.html',
  host: { class: 'flex-1 flex flex-col min-h-0' },
  styles: [
    `
    :host ::ng-deep .client-paginator .p-paginator {
      background: transparent;
      border: none;
      padding: 0;
      justify-content: flex-end;
    }
    /* Nativo: todo en una línea (filas-por-página inline, como Productos). */
    :host-context(.native-app) ::ng-deep .client-paginator .p-paginator {
      flex-wrap: nowrap;
      justify-content: center;
    }
  `,
  ],
})
export default class ClientListComponent implements OnInit, OnDestroy {
  /** Hay búsqueda o filtro de etiqueta activo (vacío = "sin resultados"). */
  public readonly hasActiveFilter = computed(
    () => !!this.searchQuery().trim() || this.selectedTagId() !== null || this.onlyWithAccount()
  );

  private readonly router = inject(Router);
  public readonly clientStore = inject(ClientStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly clientRealtime = inject(ClientRealtimeService);
  private readonly toast = inject(ToastService);
  public readonly cs = computed(() => this.tenantCurrency.localSymbol() || '$');
  /** En nativo mostramos menos números de página para que el paginador (con
   *  el select de filas) entre todo en una sola línea, como en Productos. */
  public readonly isNative = isNativeApp();

  @ViewChild(ClientFormDialogComponent)
  private formDialog!: ClientFormDialogComponent;
  @ViewChild(ConfirmDialogComponent)
  private confirmDialog!: ConfirmDialogComponent;
  @ViewChild('assignDialog') private assignDialog!: DialogComponent;
  @ViewChild('importDialog') private importDialog!: DialogComponent;
  private readonly excel = inject(ClientExcelService);
  private readonly planStore = inject(PlanStore);
  /** Importar y registro de clientes son de Pro y Avanzado. */
  public readonly customerToolsLocked = computed(() =>
    isCustomerToolsLocked(this.planStore.currentPlan()?.id)
  );
  public readonly planLoaded = computed(() => !!this.planStore.currentPlan());
  private readonly backupService = inject(ClientBackupService);
  /** Borrar todos los clientes es solo del dueño (la RPC también lo exige). */
  public readonly isOwner = inject(TeamPermissionsStore).isOwner;

  // ------------------------------- Registro de clientes (CAT-239) ---
  private readonly signupSetting = inject(CustomerSignupSettingService);
  @ViewChild('signupTour') private signupTour!: CustomerSignupTourComponent;
  /** null = todavía cargando (no se muestra el aviso). */
  public readonly signupEnabled = signal<boolean | null>(null);
  public readonly signupSaving = signal(false);
  private signupTenantId: number | null = null;

  /** El dueño cerró el aviso con la X (por tienda, en este navegador). */
  public readonly signupBannerDismissed = signal(false);
  private signupBannerKey = (tid: number) => `chy_clients_signup_banner_closed_${tid}`;

  dismissSignupBanner() {
    this.signupBannerDismissed.set(true);
    const tid = this.signupTenantId;
    if (!tid) return;
    try {
      localStorage.setItem(this.signupBannerKey(tid), '1');
    } catch {
      /* modo privado: se vuelve a mostrar la próxima vez */
    }
  }

  private async loadSignupSetting(tenantId: number) {
    this.signupTenantId = tenantId;
    try {
      this.signupBannerDismissed.set(localStorage.getItem(this.signupBannerKey(tenantId)) === '1');
    } catch {
      /* sin localStorage: se muestra */
    }
    const res = await this.signupSetting.isEnabled(tenantId);
    if (res.isRight()) this.signupEnabled.set(res.value);
  }

  /**
   * "Activar registro" del aviso: la primera vez abre el paso a paso (que
   * termina en "Activar registro"); después activa directo. Encendido, se
   * maneja desde Editar catálogo → Registro de clientes.
   */
  openSignup() {
    if (this.customerToolsLocked()) {
      this.goToPlans();
      return;
    }
    if (!CustomerSignupTourComponent.wasSeen()) {
      this.openSignupTour();
      return;
    }
    void this.enableSignup();
  }

  openSignupTour() {
    this.signupTour.show();
  }

  goToPlans() {
    void this.router.navigate(['/admin/plans']);
  }

  /** Tocar Importar: abre el selector de archivo o, si el plan no lo incluye, los planes. */
  onImportClick(input: HTMLInputElement) {
    if (this.customerToolsLocked()) {
      this.importExportDialog.hide();
      this.goToPlans();
      return;
    }
    input.click();
  }

  async enableSignup() {
    if (this.customerToolsLocked()) {
      this.signupTour.hide();
      this.goToPlans();
      return;
    }
    const tid = this.signupTenantId;
    if (!tid || this.signupSaving()) return;
    this.signupSaving.set(true);
    const res = await this.signupSetting.setEnabled(tid, true);
    this.signupSaving.set(false);
    if (res.isLeft()) {
      this.toast.warning('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    this.signupEnabled.set(true);
    this.signupTour.hide();
    this.toast.success('Listo: tus clientes ya pueden registrarse en tu catálogo');
  }

  // ------------------------------------- Exportar / Importar (CAT-239) ---
  @ViewChild('importExportDialog') private importExportDialog!: DialogComponent;
  openImportExport() {
    this.importExportDialog.show();
  }

  // ---------------------------------------------- Excel (CAT-239) ---
  public readonly importPlan = signal<ClientImportPlan | null>(null);
  public readonly importFileName = signal('');
  public readonly importing = signal(false);
  /** Filas omitidas para el aviso: "4, 7, 9…". */
  public readonly skippedRows = computed(() => {
    const skipped = this.importPlan()?.skipped ?? [];
    const head = skipped.slice(0, 8).map((s) => s.row).join(', ');
    return skipped.length > 8 ? `${head}…` : head;
  });
  public readonly importPreview = computed(() => {
    const p = this.importPlan();
    return p ? [...p.toCreate, ...p.toUpdate].slice(0, 5) : [];
  });

  exportExcel() {
    const list = this.filteredClients();
    if (!list.length) return;
    this.importExportDialog?.hide();
    const res = this.excel.exportClients(list, this.cs());
    if (res.isLeft()) this.toast.warning('No se pudo exportar la lista');
  }

  async onImportFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const rows = await this.excel.readFile(file);
    if (rows.isLeft()) {
      this.toast.warning(rows.value.message);
      return;
    }
    const iso = this.tenantCurrency.countryCode();
    const dial = SUPPORTED_COUNTRIES.find((c) => c.code === iso)?.dialCode ?? null;
    this.importPlan.set(
      planClientImport(rows.value, this.clientStore.clientList().items, dial)
    );
    this.importFileName.set(file.name);
    this.importDialog.show();
  }

  async confirmImport() {
    const plan = this.importPlan();
    if (!plan || this.importing() || this.customerToolsLocked()) return;
    const tid = await this.tenantStore.getTenantIdAsync();
    if (!tid) return;
    this.importing.set(true);
    const backup = await this.backupService.create('before_import');
    if (backup.isLeft()) {
      this.importing.set(false);
      this.toast.warning('No importamos nada: no se pudo guardar la copia de tus clientes. Intenta de nuevo.');
      return;
    }
    const res = await this.excel.applyImport(Number(tid), plan, this.clientStore.clientList().items);
    this.importing.set(false);
    if (res.isLeft()) {
      this.toast.warning('No se pudo importar: ' + res.value.message);
      return;
    }
    this.importDialog.hide();
    this.importPlan.set(null);
    await this.clientStore.loadClients();
    this.toast.success(
      `Listo: ${res.value.created} clientes nuevos y ${res.value.updated} actualizados`
    );
  }

  private readonly searchSubject = new Subject<string>();
  private searchSubscription?: Subscription;

  public readonly searchQuery = signal('');
  public readonly selectedTagId = signal<number | null>(null);
  /** Filtro "Con cuenta" (CAT-239): solo clientes registrados en el catálogo. */
  public readonly onlyWithAccount = signal(false);
  public readonly accountCount = computed(
    () => this.clientStore.clientList().items.filter((c) => c.hasAccount).length
  );
  public readonly selectedIds = signal<Set<number>>(new Set());
  public readonly bulkTagId = signal<number | null>(null);
  public readonly confirmMode = signal<'clients' | 'tag' | 'client'>('clients');
  public readonly pendingTagId = signal<number | null>(null);
  public readonly pendingClientId = signal<number | null>(null);

  public readonly filteredClients = computed(() => {
    let clients = [...this.clientStore.clientList().items];
    const query = this.searchQuery().toLowerCase().trim();
    const tagId = this.selectedTagId();

    if (query) {
      // Cédula/RIF: "12345678" también encuentra "V-12.345.678".
      const qDigits = query.replace(/\D/g, '');
      const docMatch = (doc: string | null | undefined) =>
        !!doc &&
        (doc.toLowerCase().includes(query) ||
          (qDigits.length >= 5 && doc.replace(/\D/g, '').includes(qDigits)));
      clients = clients.filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          (c.nickname?.toLowerCase().includes(query) ?? false) ||
          c.phone.toLowerCase().includes(query) ||
          docMatch(c.document) ||
          (c.email?.toLowerCase().includes(query) ?? false)
      );
    }
    if (tagId !== null) {
      clients = clients.filter((c) => c.tags.some((t) => t.id === tagId));
    }
    if (this.onlyWithAccount()) {
      clients = clients.filter((c) => c.hasAccount);
    }
    return clients;
  });

  public readonly totalClients = computed(
    () => this.clientStore.clientList().items.length
  );

  // Pagination (client-side over the filtered set).
  public readonly pageFirst = signal(0);
  public readonly pageRows = signal(10);

  public readonly currentPageClients = computed(() =>
    this.filteredClients().slice(
      this.pageFirst(),
      this.pageFirst() + this.pageRows()
    )
  );

  // Snap the page offset back when the filtered set shrinks below it.
  private readonly clampPageFirstOnOverflow = effect(() => {
    const total = this.filteredClients().length;
    const first = this.pageFirst();
    const rows = this.pageRows();
    if (total === 0) {
      if (first !== 0) this.pageFirst.set(0);
      return;
    }
    if (first >= total) {
      this.pageFirst.set(Math.floor((total - 1) / rows) * rows);
    }
  });

  public onPageChange(event: PaginatorState) {
    this.pageFirst.set(event.first ?? 0);
    this.pageRows.set(event.rows ?? 10);
  }

  public readonly selectedCount = computed(() => this.selectedIds().size);

  public readonly isAllVisibleSelected = computed(() => {
    const visible = this.currentPageClients();
    if (!visible.length) return false;
    const ids = this.selectedIds();
    return visible.every((c) => c.id !== null && ids.has(c.id));
  });

  ngOnInit() {
    this.tenantStore.getTenantIdAsync().then((tid) => {
      if (tid) {
        this.tenantCurrency.load(tid);
        void this.loadSignupSetting(tid);
      }
    });

    this.searchSubscription = this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((query) => {
        this.searchQuery.set(query);
        this.pageFirst.set(0);
      });

    this.clientStore.loadClients();
    this.clientStore.loadTags();
    void this.planStore.loadTenantPlanUsage();
    this.clientRealtime.subscribe();
  }

  ngOnDestroy() {
    this.searchSubscription?.unsubscribe();
    this.clientRealtime.unsubscribe();
  }

  onSearch(query: string) {
    this.searchSubject.next(query);
  }

  navigateToClient(client: Client) {
    this.router.navigate(['/admin/clients', encodeURIComponent(client.phone)]);
  }

  // --------------------------------------------------------------- filters ---

  toggleAccountFilter() {
    this.onlyWithAccount.update((v) => !v);
    this.pageFirst.set(0);
  }

  setTagFilter(tagId: number | null) {
    this.selectedTagId.set(tagId);
    this.pageFirst.set(0);
  }

  onDeleteTag(tagId: number, event: Event) {
    event.stopPropagation();
    this.confirmMode.set('tag');
    this.pendingTagId.set(tagId);
    this.confirmDialog.warning();
  }

  private async confirmDeleteTag() {
    const tagId = this.pendingTagId();
    if (tagId === null) return;
    this.toast.wait('Eliminando etiqueta...');
    const ok = await this.clientStore.removeTag(tagId);
    this.toast.dismissWait();
    if (ok) {
      if (this.selectedTagId() === tagId) this.selectedTagId.set(null);
      this.toast.success('Etiqueta eliminada');
    } else {
      this.toast.warning('No se pudo eliminar la etiqueta');
    }
    this.pendingTagId.set(null);
  }

  // ------------------------------------------------------------- selection ---

  toggleSelect(client: Client) {
    if (client.id === null) return;
    const ids = new Set(this.selectedIds());
    if (ids.has(client.id)) ids.delete(client.id);
    else ids.add(client.id);
    this.selectedIds.set(ids);
  }

  isSelected(client: Client): boolean {
    return client.id !== null && this.selectedIds().has(client.id);
  }

  toggleAllVisible() {
    const visible = this.currentPageClients();
    const ids = new Set(this.selectedIds());
    const allSelected = this.isAllVisibleSelected();
    for (const c of visible) {
      if (c.id === null) continue;
      if (allSelected) ids.delete(c.id);
      else ids.add(c.id);
    }
    this.selectedIds.set(ids);
  }

  clearSelection() {
    this.selectedIds.set(new Set());
  }

  // --------------------------------------------------------- add / edit ---

  openAdd() {
    this.formDialog.open(null);
  }

  openEdit(client: Client, event?: Event) {
    event?.stopPropagation();
    this.formDialog.open(client);
  }

  onDeleteClient(client: Client, event?: Event) {
    event?.stopPropagation();
    if (client.id === null) return;
    this.confirmMode.set('client');
    this.pendingClientId.set(client.id);
    this.confirmDialog.warning();
  }

  /** Se borró o se restauró una copia. */
  async onBackupsChanged() {
    this.clearSelection();
    this.pageFirst.set(0);
    await this.clientStore.loadClients();
  }

  onSaved() {
    this.clearSelection();
  }

  // ------------------------------------------------------------ delete ---

  onDeleteSelected() {
    if (!this.selectedCount()) return;
    this.confirmMode.set('clients');
    this.confirmDialog.warning();
  }

  async onConfirmDelete() {
    if (this.confirmMode() === 'tag') {
      await this.confirmDeleteTag();
      return;
    }
    const single = this.confirmMode() === 'client';
    const ids = single
      ? this.pendingClientId() !== null
        ? [this.pendingClientId() as number]
        : []
      : Array.from(this.selectedIds());
    if (!ids.length) return;
    this.toast.wait(ids.length === 1 ? 'Eliminando cliente...' : 'Eliminando clientes...');
    const ok = await this.clientStore.removeClients(ids);
    this.toast.dismissWait();
    if (ok) {
      this.toast.success(
        ids.length === 1
          ? 'Cliente eliminado exitosamente'
          : `${ids.length} clientes eliminados exitosamente`
      );
      if (single) this.pendingClientId.set(null);
      else this.clearSelection();
    } else {
      this.toast.warning('No se pudieron eliminar los clientes');
    }
  }

  confirmHeader(): string {
    if (this.confirmMode() === 'tag') return 'Eliminar etiqueta';
    if (this.confirmMode() === 'client') return 'Eliminar cliente';
    return 'Eliminar clientes';
  }

  deleteDialogContent(): string {
    if (this.confirmMode() === 'tag') {
      return 'Se eliminará la etiqueta y se desvinculará de todos los clientes. Esta acción no se puede deshacer.';
    }
    if (this.confirmMode() === 'client') {
      return '¿Seguro que quieres eliminar este cliente? Esta acción no se puede deshacer.';
    }
    const n = this.selectedCount();
    return n === 1
      ? '¿Seguro que quieres eliminar este cliente? Esta acción no se puede deshacer.'
      : `¿Seguro que quieres eliminar ${n} clientes? Esta acción no se puede deshacer.`;
  }

  // -------------------------------------------------------- assign tag ---

  openAssignTag() {
    if (!this.selectedCount()) return;
    this.bulkTagId.set(null);
    this.clientStore.loadTags();
    this.assignDialog.show();
  }

  async onConfirmAssignTag() {
    const tagId = this.bulkTagId();
    const ids = Array.from(this.selectedIds());
    if (tagId === null || !ids.length) return;
    this.toast.wait('Asignando etiqueta...');
    const ok = await this.clientStore.assignTag(tagId, ids);
    this.toast.dismissWait();
    if (ok) {
      this.toast.success('Etiqueta asignada exitosamente');
      this.assignDialog.hide();
      this.clearSelection();
    } else {
      this.toast.warning('No se pudo asignar la etiqueta');
    }
  }

  // ---------------------------------------------------------------- utils ---

  getWhatsAppLink(phone: string): string {
    const cleanPhone = phone.replace(/[^\d+]/g, '');
    return `https://wa.me/${cleanPhone}`;
  }

  formatDate(dateStr: string | null): string {
    if (!dateStr) return '—';
    const date = new Date(dateStr);
    return date.toLocaleDateString('es', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
}
