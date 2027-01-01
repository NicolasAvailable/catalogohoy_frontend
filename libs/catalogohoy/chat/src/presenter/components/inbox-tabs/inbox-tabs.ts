import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { CommentsStore } from '../../../infrastructure/comments.store';

/** Pestañas de la bandeja: Mensajes (chats) ↔ Comentarios (posts de IG/FB).
 *  Hace visible la bandeja de comentarios desde el header de Chats (Meta App
 *  Review de instagram_business_manage_comments pide que el uso sea visible). */
@Component({
  selector: 'lib-inbox-tabs',
  standalone: true,
  imports: [RouterLink, TranslocoPipe],
  template: `
    <div class="flex items-center gap-1 p-0.5 rounded-lg bg-grey-50 w-full" role="tablist">
      <a
        routerLink="/admin/chat/conversations"
        role="tab"
        data-testid="inbox-tab-messages"
        [attr.aria-selected]="active() === 'messages'"
        class="flex-1 text-center px-3 py-1.5 rounded-md text-xs font-semibold transition-colors"
        [class.bg-white]="active() === 'messages'"
        [class.shadow-sm]="active() === 'messages'"
        [class.text-grey-800]="active() === 'messages'"
        [class.text-grey-500]="active() !== 'messages'"
      >
        {{ 'Mensajes' | transloco }}
      </a>
      <a
        routerLink="/admin/chat/comments"
        role="tab"
        data-testid="inbox-tab-comments"
        [attr.aria-selected]="active() === 'comments'"
        class="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors"
        [class.bg-white]="active() === 'comments'"
        [class.shadow-sm]="active() === 'comments'"
        [class.text-grey-800]="active() === 'comments'"
        [class.text-grey-500]="active() !== 'comments'"
      >
        {{ 'Comentarios' | transloco }}
        @if (comments.openCount() > 0) {
          <span class="min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-primary-500 text-white text-[0.6rem] leading-[1.1rem] text-center">
            {{ comments.openCount() > 99 ? '99+' : comments.openCount() }}
          </span>
        }
      </a>
    </div>
  `,
})
export class InboxTabsComponent {
  readonly active = input<'messages' | 'comments'>('messages');
  protected readonly comments = inject(CommentsStore);

  constructor() {
    // Badge de comentarios sin responder: carga una vez si aún no hay datos.
    if (!this.comments.comments().length && !this.comments.isLoading()) {
      this.comments.loadComments();
    }
  }
}
