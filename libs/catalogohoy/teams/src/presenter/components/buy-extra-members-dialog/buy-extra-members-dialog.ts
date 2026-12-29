import { Component, computed, inject, signal, ViewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import { PlanStore, TEAM_MEMBER_ADDON_PRICE } from '@catalogohoy/plan';
import { TenantStore } from '@catalogohoy/tenant';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';

/** WhatsApp de soporte (+58 422-0240947): por ahí se cobra el complemento. */
const SUPPORT_WA = '584220240947';
const MIN_QTY = 1;
const MAX_QTY = 10;

/**
 * Equipo → "Agregar miembros": comprar miembros de equipo adicionales
 * (USD 4.99/mes c/u) cuando la tienda llegó al tope de su plan. El pago es
 * manual por WhatsApp y el equipo de CatalogoHoy los asigna desde el panel
 * interno (`admin_set_tenant_extra_team_members`); el límite efectivo pasa a
 * ser plan + adicionales.
 */
@Component({
  selector: 'lib-buy-extra-members-dialog',
  standalone: true,
  imports: [DialogComponent, ButtonComponent, IconComponent, DecimalPipe, TranslocoPipe],
  template: `
    <ui-dialog styleClass="max-w-md w-full">
      <div class="flex flex-col gap-5 p-2" data-testid="buy-extra-members">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 bg-violet-50 rounded-xl flex items-center justify-center shrink-0">
            <ui-icon name="users-round" styleClass="size-5 text-violet-500" />
          </div>
          <div>
            <h3 class="font-semibold text-grey-700">{{ 'Agregar miembros al equipo' | transloco }}</h3>
            <p class="text-sm text-grey-400">
              {{ 'Tu plan incluye {n} miembros y ya los estás usando.' | transloco: { n: planMembers() } }}
            </p>
          </div>
        </div>

        <div class="flex items-center justify-between gap-4 rounded-xl border border-grey-100 px-4 py-3">
          <div class="flex flex-col">
            <span class="text-sm font-medium text-grey-700">{{ 'Miembros adicionales' | transloco }}</span>
            <span class="text-xs text-grey-400">
              {{ 'USD {price} al mes cada uno' | transloco: { price: (price | number: '1.2-2') } }}
            </span>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-testid="extra-members-minus"
              class="w-8 h-8 rounded-lg border border-grey-100 flex items-center justify-center hover:bg-grey-25 disabled:opacity-40 cursor-pointer"
              [disabled]="quantity() <= minQty"
              (click)="change(-1)"
              [attr.aria-label]="'Quitar uno' | transloco"
            >
              <ui-icon name="minus" styleClass="size-4" />
            </button>
            <span class="w-6 text-center font-semibold text-grey-800" data-testid="extra-members-qty">{{ quantity() }}</span>
            <button
              type="button"
              data-testid="extra-members-plus"
              class="w-8 h-8 rounded-lg border border-grey-100 flex items-center justify-center hover:bg-grey-25 disabled:opacity-40 cursor-pointer"
              [disabled]="quantity() >= maxQty"
              (click)="change(1)"
              [attr.aria-label]="'Sumar uno' | transloco"
            >
              <ui-icon name="plus" styleClass="size-4" />
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-1 rounded-xl bg-grey-25 px-4 py-3 text-sm">
          <div class="flex justify-between text-grey-500">
            <span>{{ 'Tu equipo quedaría en' | transloco }}</span>
            <span class="font-medium text-grey-700">{{ 'Hasta {n} miembros' | transloco: { n: newTotal() } }}</span>
          </div>
          <div class="flex justify-between text-grey-500">
            <span>{{ 'Total' | transloco }}</span>
            <span class="font-bold text-grey-800" data-testid="extra-members-total">
              {{ 'USD {total} al mes' | transloco: { total: (total() | number: '1.2-2') } }}
            </span>
          </div>
        </div>

        <p class="text-xs text-grey-400">
          {{ 'Te llevamos a WhatsApp con el pedido listo. Apenas confirmemos el pago, sumamos los miembros a tu equipo y ya puedes invitarlos.' | transloco }}
        </p>

        <div class="flex flex-col-reverse sm:flex-row gap-2 sm:justify-between sm:items-center">
          @if (canUpgradePlan()) {
            <button
              type="button"
              class="text-sm font-medium text-violet-600 hover:underline cursor-pointer"
              (click)="onUpgrade()"
            >
              {{ 'O mejora tu plan' | transloco }}
            </button>
          } @else {
            <span></span>
          }
          <div class="flex gap-2 justify-end">
            <ui-button label="Cancelar" variant="outlined" severity="contrast" (click)="dialog.hide()" />
            <ui-button
              label="Pagar por WhatsApp"
              icon="message-circle"
              data-testid="extra-members-pay"
              (click)="onPay()"
            />
          </div>
        </div>
      </div>
    </ui-dialog>
  `,
})
export class BuyExtraMembersDialogComponent {
  @ViewChild(DialogComponent) dialog!: DialogComponent;

  private readonly planStore = inject(PlanStore);
  private readonly tenantStore = inject(TenantStore);

  /** El padre decide a dónde ir para mejorar el plan. */
  public upgrade?: () => void;

  protected readonly price = TEAM_MEMBER_ADDON_PRICE;
  protected readonly minQty = MIN_QTY;
  protected readonly maxQty = MAX_QTY;
  protected readonly quantity = signal(MIN_QTY);

  protected readonly planMembers = computed(() => this.planStore.maxTeamMembers());
  protected readonly newTotal = computed(() => this.planMembers() + this.quantity());
  protected readonly total = computed(
    () => Math.round(this.quantity() * TEAM_MEMBER_ADDON_PRICE * 100) / 100
  );
  /** Avanzado y Enterprise ya son el tope: solo queda comprar adicionales. */
  protected readonly canUpgradePlan = computed(() => {
    const id = this.planStore.currentPlan()?.id;
    return id !== 'avanzado' && id !== 'enterprise';
  });

  public show(): void {
    this.quantity.set(MIN_QTY);
    this.dialog.show();
  }

  protected change(delta: number): void {
    this.quantity.update((q) => Math.min(MAX_QTY, Math.max(MIN_QTY, q + delta)));
  }

  /** Mensaje para soporte con tienda, cantidad y total: con eso alcanza para
   *  cobrar y asignarlos desde el panel interno. */
  public buildWhatsappUrl(): string {
    const name = (this.tenantStore.tenantName() ?? '').trim();
    const slugValue = this.tenantStore.tenantSlug();
    const slug = slugValue ? ` (${slugValue})` : '';
    const qty = this.quantity();
    const total = this.total().toFixed(2);
    const who = name ? ` para mi tienda ${name}${slug}` : '';
    const text =
      `Hola! Quiero agregar ${qty} miembro${qty === 1 ? '' : 's'} de equipo adicional${qty === 1 ? '' : 'es'}${who}. ` +
      `Total: USD ${total} al mes (USD ${TEAM_MEMBER_ADDON_PRICE} c/u).`;
    return `https://wa.me/${SUPPORT_WA}?text=${encodeURIComponent(text)}`;
  }

  protected onPay(): void {
    window.open(this.buildWhatsappUrl(), '_blank');
    this.dialog.hide();
  }

  protected onUpgrade(): void {
    this.dialog.hide();
    this.upgrade?.();
  }
}
