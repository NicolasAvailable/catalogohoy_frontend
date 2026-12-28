import { Component, computed, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '@ui';
import { PayingClient } from '../../paying-clients.model';

type WinbackId = 'invite' | 'listen' | 'free';

interface WinbackMessage {
  id: WinbackId;
  label: string;
  /** Texto con {nombre} y {catalogo}; se rellena y se puede editar antes de enviar. */
  text: string;
}

/** Mensajes para catálogos con el plan vencido (pedido de Nicolas 2026-12-11).
 *  Mismo tono que Customer Success: informal, sin ¡¿ de apertura ni emojis.
 *  Se envían desde la app de WhatsApp del teléfono vía wa.me, así que no
 *  necesitan plantilla aprobada por Meta y se pueden editar. */
export const WINBACK_MESSAGES: WinbackMessage[] = [
  {
    id: 'invite',
    label: 'Invitar a volver',
    text:
      'Hola, {nombre}! Soy Nicolás de CatalogoHoy.\n\n' +
      'Vi que el plan de *{catalogo}* terminó y quería escribirte para invitarte a seguir usando la plataforma.\n\n' +
      'Si te quedó alguna duda o hay algo en lo que te pueda ayudar para reactivarlo, cuéntame por aquí.',
  },
  {
    id: 'listen',
    label: 'Quiero escucharte',
    text:
      'Hola, {nombre}! Soy Nicolás de CatalogoHoy, qué tal todo?\n\n' +
      'Vi que no renovaste el plan de *{catalogo}* y quería escucharte. Qué fue lo que no te funcionó o qué podemos mejorar?\n\n' +
      'Tu opinión nos ayuda muchísimo.',
  },
  {
    id: 'free',
    label: 'Mensaje libre',
    text: 'Hola, {nombre}! Soy Nicolás de CatalogoHoy.\n\n',
  },
];

function firstName(full: string | null): string {
  const first = (full ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function fillWinback(text: string, c: PayingClient): string {
  const name = firstName(c.ownerName);
  const catalog = (c.tenantName ?? '').trim();
  return text
    .replace(/Hola, \{nombre\}!/g, name ? `Hola, ${name}!` : 'Hola!')
    .replace(/\{nombre\}/g, name)
    .replace(/\*\{catalogo\}\*/g, catalog ? `*${catalog}*` : 'tu catálogo')
    .replace(/\{catalogo\}/g, catalog || 'tu catálogo');
}

/**
 * Composer de WhatsApp para catálogos vencidos: elige un mensaje, lo edita y
 * abre la app de WhatsApp (wa.me) con el texto escrito.
 */
@Component({
  selector: 'app-winback-message-dialog',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    @if (client(); as c) {
    <div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40" (click)="close()">
      <div
        class="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto"
        (click)="$event.stopPropagation()"
        role="dialog"
        aria-label="Escribir por WhatsApp"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="font-semibold text-grey-700 truncate">Escribir a {{ ownerFirstName() || (c.tenantName ?? 'la tienda') }}</h2>
            <p class="text-xs text-grey-400 truncate">
              @if (c.ownerPhone) { +{{ c.ownerPhone }} · } {{ c.tenantName ?? c.tenantSlug }}
            </p>
          </div>
          <button type="button" class="p-1 text-grey-400 hover:text-grey-600 cursor-pointer" (click)="close()" aria-label="Cerrar">
            <ui-icon name="x" size="18" />
          </button>
        </div>

        @if (!c.ownerPhone) {
        <p class="text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-700">
          Este catálogo no tiene un WhatsApp registrado. Copia el mensaje y envíalo por otro medio ({{ c.ownerEmail ?? 'sin email' }}).
        </p>
        }

        <div class="flex gap-2 overflow-x-auto pb-1">
          @for (m of messages; track m.id) {
          <button
            type="button"
            class="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
            [class]="messageId() === m.id ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-grey-100 text-grey-600'"
            (click)="pick(m.id)"
          >
            {{ m.label }}
          </button>
          }
        </div>

        <textarea
          class="w-full min-h-[14rem] px-3 py-2.5 rounded-lg border border-grey-100 text-sm leading-relaxed text-grey-700 focus:outline-none focus:border-green-400"
          [ngModel]="draft()"
          (ngModelChange)="draft.set($event)"
          aria-label="Mensaje"
        ></textarea>

        <p class="text-xs text-grey-400">
          Se abre tu WhatsApp con el mensaje escrito; ahí lo revisas y lo envías.
          Usa la cuenta de Customer Success para que quede en la bandeja de soporte.
        </p>

        <div class="flex gap-2">
          <button
            type="button"
            class="px-3.5 py-2.5 rounded-lg border border-grey-100 text-sm font-medium text-grey-600 cursor-pointer"
            (click)="copy()"
          >
            {{ copied() ? 'Copiado' : 'Copiar' }}
          </button>
          @if (c.ownerPhone) {
          <a
            class="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-700"
            [href]="link()"
            target="_blank"
            rel="noopener"
            (click)="sent.emit(c.tenantId); close()"
          >
            <ui-icon name="send" size="15" />
            Abrir en WhatsApp
          </a>
          }
        </div>
      </div>
    </div>
    }
  `,
})
export class WinbackMessageDialog {
  readonly sent = output<number>();

  protected readonly messages = WINBACK_MESSAGES;
  protected readonly client = signal<PayingClient | null>(null);
  protected readonly messageId = signal<WinbackId>('invite');
  protected readonly draft = signal('');
  protected readonly copied = signal(false);

  protected readonly ownerFirstName = computed(() => firstName(this.client()?.ownerName ?? null));
  protected readonly link = computed(() => {
    const phone = (this.client()?.ownerPhone ?? '').replace(/\D/g, '');
    return `https://wa.me/${phone}?text=${encodeURIComponent(this.draft())}`;
  });

  open(client: PayingClient): void {
    this.client.set(client);
    this.copied.set(false);
    this.pick('invite');
  }

  protected close(): void {
    this.client.set(null);
  }

  protected pick(id: WinbackId): void {
    const c = this.client();
    const m = this.messages.find((x) => x.id === id);
    if (!c || !m) return;
    this.messageId.set(id);
    this.draft.set(fillWinback(m.text, c));
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.draft());
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }
}
