import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@shared/infrastructure';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';
import { backupRowsToClients, CLIENT_BACKUP_REASON_LABEL, ClientBackup } from '../../../domain/client-backup';
import { ClientBackupService } from '../../../infrastructure/client-backup.service';
import { ClientExcelService } from '../../../infrastructure/client-excel.service';
import { ClientStore } from '../../../infrastructure/client.store';

/** Copias de seguridad de Clientes y "Borrar todos" (pedido de Moto Fox). */
@Component({
  selector: 'lib-client-backups-dialog',
  standalone: true,
  imports: [ButtonComponent, DatePipe, DialogComponent, FormsModule, IconComponent, TranslocoPipe],
  templateUrl: './client-backups-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientBackupsDialogComponent {
  private readonly backupsDialog = viewChild.required<DialogComponent>('backupsDialog');
  private readonly wipeDialog = viewChild.required<DialogComponent>('wipeDialog');
  private readonly service = inject(ClientBackupService);
  private readonly excel = inject(ClientExcelService);
  private readonly toast = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  public readonly clientStore = inject(ClientStore);

  public readonly currencySymbol = input('$');
  /** La lista cambió (se borró o se restauró). */
  public readonly changed = output<void>();

  public readonly backups = signal<ClientBackup[]>([]);
  public readonly loading = signal(false);
  public readonly loadFailed = signal(false);
  public readonly creating = signal(false);
  public readonly restoringId = signal<number | null>(null);
  /** Copia que espera el segundo clic para restaurarse. */
  public readonly confirmingId = signal<number | null>(null);
  public readonly wiping = signal(false);
  public readonly typed = signal('');
  public readonly total = computed(() => this.clientStore.clientList().items.length);
  public readonly reasonLabel = CLIENT_BACKUP_REASON_LABEL;

  // --------------------------------------------------------------- copias ---

  openBackups() {
    this.confirmingId.set(null);
    this.backupsDialog().show();
    void this.load();
  }

  async load() {
    this.loading.set(true);
    const res = await this.service.list();
    this.loadFailed.set(res.isLeft());
    if (res.isRight()) this.backups.set(res.value);
    this.loading.set(false);
  }

  async createNow() {
    if (this.creating() || !this.total()) return;
    this.creating.set(true);
    const res = await this.service.create('manual');
    if (res.isLeft()) this.toast.warning('No se pudo crear la copia. Intenta de nuevo.');
    else {
      this.toast.success('Copia creada');
      await this.load();
    }
    this.creating.set(false);
  }

  async download(backup: ClientBackup) {
    const rows = await this.service.getRows(backup.id);
    const res = rows.isRight()
      ? this.excel.exportClients(backupRowsToClients(rows.value, this.clientStore.tags()), this.currencySymbol(), {
          fileName: `copia_clientes_${backup.createdAt.slice(0, 10)}`,
          includeStats: false,
        })
      : rows;
    if (res.isLeft()) this.toast.warning('No se pudo descargar la copia. Intenta de nuevo.');
  }

  async restore(backup: ClientBackup) {
    if (this.restoringId() !== null) return;
    this.restoringId.set(backup.id);
    const res = await this.service.restore(backup.id);
    this.restoringId.set(null);
    this.confirmingId.set(null);
    if (res.isLeft()) {
      this.toast.warning('No se pudo restaurar la copia. Intenta de nuevo.');
      return;
    }
    if (res.value) this.changed.emit();
    this.toast.success(
      res.value
        ? this.transloco.translate('Listo: recuperamos {n} clientes', { n: res.value })
        : 'No faltaba ningún cliente de esa copia'
    );
    await this.load();
  }

  // --------------------------------------------------------- borrar todos ---

  openWipe() {
    this.typed.set('');
    this.wipeDialog().show();
  }

  canWipe(): boolean {
    const word = this.transloco.translate('BORRAR');
    return !this.wiping() && this.typed().trim().toUpperCase() === word.toUpperCase();
  }

  async wipe() {
    if (!this.canWipe()) return;
    this.wiping.set(true);
    const res = await this.service.deleteAll();
    this.wiping.set(false);
    if (res.isLeft()) {
      this.toast.warning('No se pudo borrar. Tus clientes siguen como estaban.');
      return;
    }
    this.wipeDialog().hide();
    this.changed.emit();
    this.toast.success(
      this.transloco.translate('Borramos {n} clientes. La copia quedó guardada en Copias de seguridad.', { n: res.value })
    );
  }
}
