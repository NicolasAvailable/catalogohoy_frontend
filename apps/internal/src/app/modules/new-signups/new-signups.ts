import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@ui';
import { NewSignup, NewSignupsService } from './new-signups.service';
import {
  QUICK_MESSAGES,
  QuickMessageId,
  fillMessage,
  firstName,
  suggestedMessage,
  waLink,
} from './new-signups.messages';

type Filter = 'all' | 'pending' | 'no_products' | 'not_contacted';

/**
 * Vista interna "Nuevos registros" (CAT-214): tiendas recién creadas con el
 * WhatsApp del registro y un botón "Escribir" que abre la app de WhatsApp del
 * teléfono (wa.me) con un mensaje predefinido y editable. Complementa los
 * seguimientos automáticos de `cs-followups`: el número de Nicolás está en
 * coexistencia, así que lo enviado desde la app queda espejado en la bandeja
 * de soporte y aquí se ve como "Contactado".
 */
@Component({
  selector: 'app-new-signups',
  standalone: true,
  imports: [IconComponent, FormsModule, RouterLink],
  host: { class: 'flex-1 flex flex-col min-h-0 gap-4' },
  template: `
    <header class="shrink-0 flex items-start justify-between gap-3">
      <div>
        <h1 class="text-xl font-bold text-grey-700">Nuevos registros</h1>
        <p class="text-sm text-grey-400 mt-0.5">
          Escríbele a cada tienda nueva desde tu WhatsApp con un mensaje listo para editar.
        </p>
      </div>
      <button
        type="button"
        class="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-grey-100 text-sm font-medium text-grey-600 hover:bg-grey-50 cursor-pointer disabled:opacity-60"
        [disabled]="isLoading()"
        (click)="load()"
        aria-label="Recargar"
      >
        <ui-icon name="refresh-cw" size="15" [styleClass]="isLoading() ? 'animate-spin' : ''" />
        <span class="hidden sm:inline">Recargar</span>
      </button>
    </header>

    <!-- Filtros -->
    <section class="shrink-0 flex flex-col gap-2">
      <div class="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        @for (f of filters; track f.id) {
        <button
          type="button"
          class="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border cursor-pointer transition-colors"
          [class]="filter() === f.id ? 'bg-primary-500 border-primary-500 text-white' : 'bg-white border-grey-100 text-grey-600'"
          (click)="filter.set(f.id)"
        >
          {{ f.label }}
          <span class="text-xs opacity-80">{{ counts()[f.id] }}</span>
        </button>
        }
      </div>
      <div class="flex gap-2">
        <input
          type="search"
          class="flex-1 min-w-0 px-3 py-2 rounded-lg border border-grey-100 bg-white text-sm focus:outline-none focus:border-primary-300"
          placeholder="Buscar por nombre, catálogo o teléfono"
          [ngModel]="search()"
          (ngModelChange)="search.set($event)"
        />
        <select
          class="px-3 py-2 rounded-lg border border-grey-100 bg-white text-sm"
          [ngModel]="days()"
          (ngModelChange)="setDays($event)"
          aria-label="Periodo"
        >
          <option [ngValue]="1">Hoy y ayer</option>
          <option [ngValue]="3">3 días</option>
          <option [ngValue]="7">7 días</option>
          <option [ngValue]="14">14 días</option>
          <option [ngValue]="30">30 días</option>
        </select>
      </div>
    </section>

    <!-- Lista -->
    <section class="flex-1 min-h-0 flex flex-col gap-2">
      @if (isLoading()) {
      <p class="py-10 text-center text-grey-400">Cargando…</p>
      } @else if (error()) {
      <p class="py-10 text-center text-red-500">{{ error() }}</p>
      } @else {
      @for (s of visible(); track s.tenantId) {
      <article class="bg-white rounded-xl border border-grey-50 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div class="flex-1 min-w-0 flex flex-col gap-1">
          <div class="flex items-center gap-2 min-w-0">
            <strong class="font-semibold text-grey-700 truncate">{{ s.ownerName || 'Sin nombre' }}</strong>
            <span class="text-xs text-grey-400 shrink-0">· {{ ago(s.createdAt) }}</span>
          </div>
          <a
            [routerLink]="['/tenants', s.tenantId]"
            class="text-sm text-grey-500 truncate hover:text-primary-600"
          >{{ catalogLabel(s) }}</a>
          <div class="flex flex-wrap gap-1.5 mt-0.5">
            @if (s.onboardingPending) {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-700">Sin terminar registro</span>
            } @else if (s.productCount === 0) {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-orange-50 text-orange-600">Sin productos</span>
            } @else {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-green-50 text-green-700">{{ s.productCount }} productos</span>
            }
            @if (s.planId && s.planId !== 'gratis') {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-primary-50 text-primary-600 capitalize">{{ s.planId }}</span>
            }
            @if (s.lastInboundAt) {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-sky-50 text-sky-700">Respondió {{ ago(s.lastInboundAt) }}</span>
            } @else if (contactedAt(s); as at) {
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-violet-50 text-violet-600">Contactado {{ ago(at) }}</span>
            }
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          @if (s.phone.length >= 8) {
          <span class="text-xs text-grey-400 sm:hidden flex-1">+{{ s.phone }}</span>
          <span class="text-xs text-grey-400 hidden sm:inline">+{{ s.phone }}</span>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-700 cursor-pointer"
            (click)="openComposer(s)"
          >
            <ui-icon name="message-circle" size="15" />
            Escribir
          </button>
          } @else {
          <span class="text-xs text-grey-400">Sin WhatsApp</span>
          }
        </div>
      </article>
      } @empty {
      <div class="py-14 flex flex-col items-center gap-2 text-grey-400">
        <ui-icon name="users" size="28" styleClass="text-grey-200" />
        <span>No hay registros con este filtro.</span>
      </div>
      }
      }
    </section>

    <!-- Composer (bottom sheet en el teléfono, modal en escritorio) -->
    @if (target(); as s) {
    <div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40" (click)="closeComposer()">
      <div
        class="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto"
        (click)="$event.stopPropagation()"
        role="dialog"
        aria-label="Escribir por WhatsApp"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="font-semibold text-grey-700 truncate">Escribir a {{ firstName(s.ownerName) || 'la tienda' }}</h2>
            <p class="text-xs text-grey-400 truncate">+{{ s.phone }} · {{ catalogLabel(s) }}</p>
          </div>
          <button type="button" class="p-1 text-grey-400 hover:text-grey-600 cursor-pointer" (click)="closeComposer()" aria-label="Cerrar">
            <ui-icon name="x" size="18" />
          </button>
        </div>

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
          class="w-full min-h-[18rem] px-3 py-2.5 rounded-lg border border-grey-100 text-sm leading-relaxed text-grey-700 focus:outline-none focus:border-green-400"
          [ngModel]="draft()"
          (ngModelChange)="draft.set($event)"
          aria-label="Mensaje"
        ></textarea>

        <p class="text-xs text-grey-400">
          Se abre tu WhatsApp con el mensaje escrito; ahí lo revisas y lo envías.
          Usa la cuenta de Customer Success (WhatsApp Business) para que quede en la bandeja de soporte.
        </p>

        <div class="flex gap-2">
          <button
            type="button"
            class="px-3.5 py-2.5 rounded-lg border border-grey-100 text-sm font-medium text-grey-600 cursor-pointer"
            (click)="copy()"
          >
            {{ copied() ? 'Copiado' : 'Copiar' }}
          </button>
          <a
            class="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-700"
            [href]="link()"
            target="_blank"
            rel="noopener"
            (click)="markSent(s)"
          >
            <ui-icon name="send" size="15" />
            Abrir en WhatsApp
          </a>
        </div>
      </div>
    </div>
    }
  `,
})
export class NewSignups implements OnInit {
  private readonly service = inject(NewSignupsService);

  protected readonly messages = QUICK_MESSAGES;
  protected readonly firstName = firstName;
  protected readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'pending', label: 'Sin terminar' },
    { id: 'no_products', label: 'Sin productos' },
    { id: 'not_contacted', label: 'Sin contactar' },
  ];

  protected readonly signups = signal<NewSignup[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly days = signal(3);
  protected readonly filter = signal<Filter>('not_contacted');
  protected readonly search = signal('');
  /** Abiertos en WhatsApp en esta sesión (el espejo de coexistencia tarda unos segundos). */
  private readonly sentNow = signal<Map<number, string>>(new Map());

  protected readonly target = signal<NewSignup | null>(null);
  protected readonly messageId = signal<QuickMessageId>('welcome');
  protected readonly draft = signal('');
  protected readonly copied = signal(false);
  protected readonly link = computed(() => {
    const s = this.target();
    return s ? waLink(s.phone, this.draft()) : '';
  });

  private matches(s: NewSignup, f: Filter): boolean {
    switch (f) {
      case 'pending':
        return s.onboardingPending;
      case 'no_products':
        return !s.onboardingPending && s.productCount === 0;
      case 'not_contacted':
        return s.phone.length >= 8 && !this.contactedAt(s) && !s.lastInboundAt;
      default:
        return true;
    }
  }

  private readonly searched = computed(() => {
    const q = this.search().toLowerCase().trim();
    const digits = q.replace(/\D/g, '');
    this.sentNow(); // recalcula "Sin contactar" al abrir WhatsApp
    if (!q) return this.signups();
    return this.signups().filter(
      (s) =>
        (s.ownerName ?? '').toLowerCase().includes(q) ||
        (s.catalogName ?? '').toLowerCase().includes(q) ||
        (s.slug ?? '').toLowerCase().includes(q) ||
        (digits.length >= 3 && s.phone.includes(digits))
    );
  });

  protected readonly counts = computed(() => {
    const list = this.searched();
    const out = {} as Record<Filter, number>;
    for (const f of this.filters) out[f.id] = list.filter((s) => this.matches(s, f.id)).length;
    return out;
  });

  protected readonly visible = computed(() =>
    this.searched().filter((s) => this.matches(s, this.filter()))
  );

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    const res = await this.service.list(this.days());
    res
      .mapRight((rows) => this.signups.set(rows))
      .mapLeft((e) => this.error.set(e.message));
    this.isLoading.set(false);
  }

  protected setDays(d: number): void {
    this.days.set(Number(d));
    this.load();
  }

  protected contactedAt(s: NewSignup): string | null {
    return this.sentNow().get(s.tenantId) ?? s.lastOutboundAt;
  }

  protected openComposer(s: NewSignup): void {
    this.target.set(s);
    this.copied.set(false);
    this.pick(suggestedMessage(s));
  }

  protected closeComposer(): void {
    this.target.set(null);
  }

  protected pick(id: QuickMessageId): void {
    const s = this.target();
    const m = this.messages.find((x) => x.id === id);
    if (!s || !m) return;
    this.messageId.set(id);
    this.draft.set(fillMessage(m.text, s));
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.draft());
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  protected markSent(s: NewSignup): void {
    this.sentNow.update((m) => new Map(m).set(s.tenantId, new Date().toISOString()));
    this.closeComposer();
  }

  /** Las tiendas sin terminar tienen slug temporal (tienda-xxxx): no aporta. */
  protected catalogLabel(s: NewSignup): string {
    if (s.catalogName?.trim()) return s.catalogName;
    if (s.slug && !/^(mi-)?tienda-/.test(s.slug)) return s.slug;
    return 'Catálogo sin nombre';
  }

  protected ago(iso: string): string {
    const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    return `hace ${d} d`;
  }
}
