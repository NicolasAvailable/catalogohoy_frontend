import { Component, inject, output, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { TenantStore } from '@catalogohoy/tenant';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { ButtonComponent, DialogComponent, IconComponent, ToggleComponent } from '@ui';
import {
  DEFAULT_ORDER_PDF_SETTINGS,
  OrderPdfSettings,
} from '../../../domain';
import { OrderService } from '../../../infrastructure/order.service';

interface PdfOption {
  key: keyof OrderPdfSettings;
  icon: string;
  label: string;
  hint: string;
}

/** Menú ⋯ de una orden → "Configurar PDF": qué muestra el PDF de órdenes de la
 *  tienda. Se guarda por tienda y lo usan todas las descargas siguientes (el
 *  botón de descarga y la factura por WhatsApp). */
@Component({
  selector: 'lib-order-pdf-settings-dialog',
  imports: [DialogComponent, ButtonComponent, IconComponent, ToggleComponent, FormsModule, TranslocoPipe],
  templateUrl: './order-pdf-settings-dialog.html',
})
export class OrderPdfSettingsDialogComponent {
  /** Se guardó la configuración (emite la configuración nueva). */
  readonly saved = output<OrderPdfSettings>();

  @ViewChild(DialogComponent) dialog!: DialogComponent;

  private readonly orderService = inject(OrderService);
  private readonly tenantStore = inject(TenantStore);
  private readonly toast = inject(ToastService);

  protected readonly options: PdfOption[] = [
    { key: 'showPhotos', icon: 'image', label: 'Fotos de los productos', hint: 'Sin fotos el PDF pesa menos y se genera más rápido.' },
    { key: 'showSku', icon: 'tag', label: 'SKU de cada producto', hint: 'El código debajo del nombre del producto.' },
    { key: 'showLogo', icon: 'store', label: 'Logo de la tienda', hint: 'En la esquina superior del PDF.' },
    { key: 'showNotes', icon: 'file-text', label: 'Notas de la orden', hint: 'Los comentarios que tenga la orden.' },
  ];

  protected readonly settings = signal<OrderPdfSettings>({ ...DEFAULT_ORDER_PDF_SETTINGS });
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);

  public async show(): Promise<void> {
    this.isLoading.set(true);
    this.dialog.show();
    const tid = Number(await this.tenantStore.getTenantIdAsync());
    this.settings.set(
      tid ? await this.orderService.getOrderPdfSettings(tid) : { ...DEFAULT_ORDER_PDF_SETTINGS }
    );
    this.isLoading.set(false);
  }

  protected set(key: keyof OrderPdfSettings, value: boolean): void {
    this.settings.update((s) => ({ ...s, [key]: value }));
  }

  protected onCancel(): void {
    this.dialog.hide();
  }

  protected async onSave(): Promise<void> {
    const tid = Number(await this.tenantStore.getTenantIdAsync());
    if (!tid || this.isSaving()) return;
    this.isSaving.set(true);
    const res = await this.orderService.saveOrderPdfSettings(tid, this.settings());
    this.isSaving.set(false);
    res.fold(
      () => this.toast.error(new Exception('No se pudo guardar la configuración del PDF')),
      (value) => {
        this.toast.success('Configuración del PDF guardada');
        this.dialog.hide();
        this.saved.emit(value);
      }
    );
  }
}
