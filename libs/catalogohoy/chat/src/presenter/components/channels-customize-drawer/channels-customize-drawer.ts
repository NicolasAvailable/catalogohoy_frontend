import { Component, computed, inject, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { IconComponent } from '@ui';
import { CHANNEL_LABELS, ChatChannel, INBOX_ACCOUNT_COLORS } from '../../../domain';
import { InboxAccountsStore, InboxAccountView } from '../../../infrastructure/inbox-accounts.store';
import { AccountChipComponent } from '../account-chip/account-chip';

/** Panel lateral derecho (se superpone a la bandeja) para ponerle nombre y
 *  color a cada número o cuenta conectada. Se abre desde el menú ⋮ de Chats. */
@Component({
  selector: 'lib-channels-customize-drawer',
  standalone: true,
  imports: [FormsModule, TranslocoPipe, IconComponent, AccountChipComponent],
  templateUrl: './channels-customize-drawer.html',
  host: { '(document:keydown.escape)': 'close()' },
})
export class ChannelsCustomizeDrawerComponent {
  protected readonly accountsStore = inject(InboxAccountsStore);
  private readonly toast = inject(ToastService);

  readonly open = model(false);

  protected readonly palette = INBOX_ACCOUNT_COLORS;
  protected readonly channelLabels = CHANNEL_LABELS;
  protected readonly logos: Record<ChatChannel, string> = {
    whatsapp: '/images/whatsapp.svg',
    instagram: '/images/instagram.svg',
    tiktok: '/images/tiktok.svg',
    messenger: '/images/messenger.svg',
  };

  protected readonly editingId = signal<string | null>(null);
  protected readonly editLabel = signal('');
  protected readonly editColor = signal<string>(INBOX_ACCOUNT_COLORS[0]);
  protected readonly saving = signal(false);

  protected readonly accounts = computed(() => {
    const order: ChatChannel[] = ['whatsapp', 'instagram', 'tiktok', 'messenger'];
    return [...this.accountsStore.activeAccounts()].sort(
      (a, b) => order.indexOf(a.channel) - order.indexOf(b.channel)
    );
  });

  close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.editingId.set(null);
  }

  protected startEdit(account: InboxAccountView): void {
    this.editingId.set(account.id);
    this.editLabel.set(account.label ?? '');
    this.editColor.set(account.displayColor);
  }

  protected async saveEdit(account: InboxAccountView): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    const ok = await this.accountsStore.saveSettings(account, this.editLabel(), this.editColor());
    this.saving.set(false);
    if (!ok) {
      this.toast.error(new Exception('No se pudo guardar la cuenta'));
      return;
    }
    this.editingId.set(null);
    this.toast.success('Cuenta actualizada');
  }
}
