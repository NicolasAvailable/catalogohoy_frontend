import { Component, computed, input } from '@angular/core';

/** Chip con el nombre y el color de la cuenta conectada (número de WhatsApp,
 *  cuenta de IG/TikTok, página de FB) por donde llegó o sale un chat. */
@Component({
  selector: 'lib-account-chip',
  standalone: true,
  template: `
    <span
      data-testid="account-chip"
      class="inline-flex items-center gap-1.5 max-w-full rounded-full font-medium whitespace-nowrap"
      [class]="size() === 'sm' ? 'text-[11px] px-2 py-px' : 'text-xs px-2.5 py-0.5'"
      [style.background]="bg()"
      [style.color]="fg()"
      [title]="title() || name()"
    >
      <span class="size-1.5 rounded-full shrink-0" [style.background]="color()"></span>
      <span class="truncate">{{ name() }}</span>
    </span>
  `,
})
export class AccountChipComponent {
  readonly name = input.required<string>();
  readonly color = input<string>('#3b6ef6');
  readonly title = input<string | null>(null);
  readonly size = input<'sm' | 'md'>('sm');

  protected readonly bg = computed(() => `color-mix(in srgb, ${this.color()} 13%, transparent)`);
  protected readonly fg = computed(() => `color-mix(in srgb, ${this.color()} 78%, #0f172a)`);
}
