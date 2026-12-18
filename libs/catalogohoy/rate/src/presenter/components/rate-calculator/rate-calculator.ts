import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ToastService } from '@shared/infrastructure';
import { IconComponent } from '@ui';
import { RateType } from '../../../domain/rate';
import { RateStore } from '../../../infrastructure/rate.store';

type Side = 'foreign' | 'bs';

interface CurrencyOption {
  type: RateType;
  label: string;
  symbol: string;
  value: number;
}

const FORMATTER = new Intl.NumberFormat('es-VE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formatea al estilo venezolano: 1.014,04 */
export function formatAmount(value: number): string {
  return Number.isFinite(value) ? FORMATTER.format(value) : '';
}

/**
 * Interpreta lo que escribe el usuario. Acepta "1.234,56" (formato VE),
 * "1234,56", "1234.56" y "1,234.56". Devuelve null si no hay número.
 */
export function parseAmount(raw: string): number | null {
  let s = (raw ?? '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // El separador que aparece de último es el decimal.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = s.split(',').length > 2 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot > -1) {
    // Solo puntos: "1.000" o "1.000.000" son miles; "1.5" es decimal.
    const parts = s.split('.');
    const looksLikeThousands = parts.length > 2 || (parts[1].length === 3 && parts[0] !== '0');
    if (looksLikeThousands) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

@Component({
  selector: 'lib-rate-calculator',
  standalone: true,
  imports: [IconComponent, TranslocoPipe],
  templateUrl: './rate-calculator.html',
  styleUrl: './rate-calculator.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RateCalculator {
  private readonly rateStore = inject(RateStore);
  private readonly toast = inject(ToastService);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Tasa activa del catálogo (la que el comercio tiene seleccionada). */
  protected readonly catalogRate = computed<RateType>(
    () => this.rateStore.rate()?.active_rate ?? 'bcv_usd'
  );

  protected readonly options = computed<CurrencyOption[]>(() => {
    const r = this.rateStore.rate();
    const list: CurrencyOption[] = [
      { type: 'bcv_usd', label: 'Dólar BCV', symbol: '$', value: Number(r?.bcv_usd ?? 0) },
      { type: 'bcv_eur', label: 'Euro BCV', symbol: '€', value: Number(r?.bcv_eur ?? 0) },
      { type: 'custom', label: 'Tasa personalizada', symbol: '$', value: Number(r?.custom_rate ?? 0) },
    ];
    // La tasa personalizada solo aparece si el comercio la configuró.
    return list.filter((o) => o.type !== 'custom' || o.value > 0);
  });

  /** Divisa elegida en la calculadora. Arranca en la del catálogo y se
   *  reinicia si el comercio cambia la tasa activa. No toca la config. */
  protected readonly selected = linkedSignal<RateType>(() => this.catalogRate());

  protected readonly current = computed<CurrencyOption>(() => {
    const opts = this.options();
    return opts.find((o) => o.type === this.selected()) ?? opts[0];
  });

  protected readonly menuOpen = signal(false);

  protected readonly foreignText = signal(formatAmount(1));
  protected readonly bsText = signal('');
  private readonly lastEdited = signal<Side>('foreign');

  /** Variación respecto al día anterior (solo tasas BCV). */
  protected readonly change = computed(() => {
    const daily = this.rateStore.bcvDaily();
    const opt = this.current();
    if (!daily?.previous || opt.type === 'custom' || !opt.value) return null;
    const prev = opt.type === 'bcv_usd' ? daily.previous.usd : daily.previous.eur;
    if (!prev) return null;
    const diff = opt.value - prev;
    return {
      diff,
      pct: (diff / prev) * 100,
      direction: Math.abs(diff) < 0.005 ? 'flat' : diff > 0 ? 'up' : 'down',
    };
  });

  protected readonly updatedAt = computed(() => {
    const iso = this.rateStore.bcvDaily()?.fetchedAt;
    if (!iso) return '';
    // Hora de Venezuela: la tasa que publica el BCV se lee por día de Caracas.
    const date = new Date(iso);
    const weekday = new Intl.DateTimeFormat('es-VE', { weekday: 'long', timeZone: 'America/Caracas' }).format(date);
    const day = new Intl.DateTimeFormat('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/Caracas',
    }).format(date);
    const text = `${weekday}, ${day}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  });

  protected readonly formatAmount = formatAmount;
  protected readonly abs = Math.abs;

  constructor() {
    // Cuando cambia la tasa (otra divisa o la tasa se actualiza),
    // recalcula el lado que el usuario no está escribiendo.
    effect(() => {
      const rate = this.current()?.value ?? 0;
      untracked(() => this.recalculate(this.lastEdited(), rate));
    });
  }

  protected toggleMenu(event: Event) {
    event.stopPropagation();
    this.menuOpen.update((v) => !v);
  }

  protected pick(type: RateType) {
    this.selected.set(type);
    this.menuOpen.set(false);
  }

  protected onInput(side: Side, raw: string) {
    // Solo dígitos y separadores.
    const clean = raw.replace(/[^\d.,]/g, '');
    (side === 'foreign' ? this.foreignText : this.bsText).set(clean);
    this.lastEdited.set(side);
    this.recalculate(side, this.current()?.value ?? 0);
  }

  protected onBlur(side: Side) {
    const text = side === 'foreign' ? this.foreignText : this.bsText;
    const n = parseAmount(text());
    text.set(n === null ? '' : formatAmount(n));
  }

  protected async copy(side: Side) {
    const value = side === 'foreign' ? this.foreignText() : this.bsText();
    const n = parseAmount(value);
    if (n === null) return;
    try {
      await navigator.clipboard.writeText(formatAmount(n));
      this.toast.success('Monto copiado');
    } catch {
      this.toast.warning('No se pudo copiar');
    }
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: Event) {
    if (this.menuOpen() && !this.host.nativeElement.contains(event.target as Node)) {
      this.menuOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape() {
    this.menuOpen.set(false);
  }

  private recalculate(from: Side, rate: number) {
    if (from === 'foreign') {
      const n = parseAmount(this.foreignText());
      this.bsText.set(n === null || !rate ? '' : formatAmount(n * rate));
    } else {
      const n = parseAmount(this.bsText());
      this.foreignText.set(n === null || !rate ? '' : formatAmount(n / rate));
    }
  }
}
