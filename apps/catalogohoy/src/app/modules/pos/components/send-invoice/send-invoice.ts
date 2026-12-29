import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  EcommerceConfigStore,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import {
  Order,
  orderActionErrorMessage,
  OrderPdfService,
  OrderService,
} from '@catalogohoy/order';
import { TranslocoPipe } from '@jsverse/transloco';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { IconComponent, InputPhoneComponent } from '@ui';

/** Nombre con el que se guarda una venta sin cliente asignado. */
export const WALK_IN_NAME = 'Venta en tienda';

/**
 * Botón "Enviar por WhatsApp" de una venta del POS: manda la factura en PDF al
 * cliente, igual que "Enviar factura" en Órdenes. Si la venta no tiene teléfono
 * (o está sin código de país) lo pide y lo guarda en la orden, porque la edge
 * `send-order-action` le escribe a `orders.phone`.
 */
@Component({
  selector: 'pos-send-invoice',
  standalone: true,
  imports: [FormsModule, IconComponent, InputPhoneComponent, TranslocoPipe],
  templateUrl: './send-invoice.html',
  styleUrl: './send-invoice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PosSendInvoice {
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly configStore = inject(EcommerceConfigStore);
  private readonly orderPdf = inject(OrderPdfService);
  private readonly orderService = inject(OrderService);
  private readonly toast = inject(ToastService);

  readonly order = input.required<Order>();
  /** La orden con el teléfono (y nombre) recién guardados. */
  readonly orderChange = output<Order>();

  readonly sending = signal(false);
  readonly sentOrderId = signal<number | null>(null);
  readonly askPhone = signal(false);
  readonly phoneDraft = signal('');
  readonly nameDraft = signal('');

  readonly sent = computed(() => this.sentOrderId() === this.order().id);
  readonly canSend = computed(() => this.isFullPhone(this.phoneDraft()));
  readonly noCustomer = computed(() => {
    const name = this.order().name?.trim();
    return !name || name === WALK_IN_NAME;
  });
  readonly defaultCountry = computed(() =>
    (
      this.tenantCurrency.countryCode() ??
      this.configStore.config()?.countryCode ??
      'VE'
    ).toLowerCase()
  );

  /** Teléfono al que se le puede escribir: con código de país. */
  private isFullPhone(phone: string): boolean {
    return phone.trim().startsWith('+') && phone.replace(/\D/g, '').length >= 10;
  }

  start(): void {
    if (this.sending()) return;
    const order = this.order();
    if (this.isFullPhone(order.phone ?? '')) {
      void this.send(order);
      return;
    }
    this.phoneDraft.set(order.phone ?? '');
    this.nameDraft.set('');
    this.askPhone.set(true);
  }

  /** Guarda el teléfono en la venta y envía la factura. */
  async confirmPhone(): Promise<void> {
    if (!this.canSend() || this.sending()) return;
    this.sending.set(true);
    const order = this.order();
    const phone = this.phoneDraft().trim();
    // Sin nombre el mensaje saludaría "Hola Venta" (de "Venta en tienda").
    const name = this.noCustomer()
      ? this.nameDraft().trim() || 'Cliente'
      : order.name;
    const saved = await this.orderService.setOrderContact(
      order.id,
      order.tenantId,
      { phone, name }
    );
    this.sending.set(false);
    if (saved.isLeft()) {
      this.toast.error(
        new Exception('No se pudo guardar el teléfono. Prueba de nuevo.')
      );
      return;
    }
    const updated = { ...order, phone, name };
    this.askPhone.set(false);
    this.orderChange.emit(updated);
    await this.send(updated);
  }

  private async send(order: Order): Promise<void> {
    this.sending.set(true);
    const error = await this.orderPdf.sendByWhatsApp(order);
    this.sending.set(false);
    if (error) {
      this.toast.error(new Exception(orderActionErrorMessage(error)));
      return;
    }
    this.sentOrderId.set(order.id);
    this.toast.success('Factura enviada por WhatsApp');
  }
}
