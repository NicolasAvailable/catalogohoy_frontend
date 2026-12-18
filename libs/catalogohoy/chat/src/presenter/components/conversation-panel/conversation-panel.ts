import { NgClass } from '@angular/common';
import { PickerComponent } from '@ctrl/ngx-emoji-mart';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { TooltipModule } from 'primeng/tooltip';
import { ImageGalleryComponent } from '@catalogohoy/product';
import { TenantStore } from '@catalogohoy/tenant';
import { WhatsAppService, WhatsAppStore } from '@catalogohoy/whatsapp';
import { ToastService } from '@shared/infrastructure';
import {
  ButtonComponent,
  ConfirmDialogService,
  IconComponent,
  ImageComponent,
  ImageEditorComponent,
  ImageEditorResult,
  ImageEditorState,
  ImageEditorTool,
} from '@ui';
import { ChatMessage } from '../../../domain';
import { ChatStore } from '../../../infrastructure/chat.store';
import { InboxAccountsStore } from '../../../infrastructure/inbox-accounts.store';
import { AccountChipComponent } from '../account-chip/account-chip';
import { InboxAgentService } from '../../../infrastructure/inbox-agent.service';
import { InboxAgentStore } from '../../../infrastructure/inbox-agent.store';
import { ChatAudioPlayerComponent } from '../audio-player/audio-player';
import { PhonePlusPipe } from '../phone-plus.pipe';
import { WaFormatPipe } from '../wa-format.pipe';

/** Adjunto pendiente en el overlay de preview. Si la imagen se editó, `file`
 *  es el resultado y `original` + `editState` permiten reabrir el editor sobre
 *  el original sin perder calidad. */
interface PendingAttachment {
  file: File;
  preview: string;
  caption: string;
  kind: 'image' | 'document';
  name: string;
  original?: File;
  editState?: ImageEditorState;
}

@Component({
  selector: 'lib-conversation-panel',
  standalone: true,
  imports: [
    FormsModule,
    NgClass,
    RouterLink,
    TooltipModule,
    IconComponent,
    ButtonComponent,
    ImageComponent,
    ImageGalleryComponent,
    ImageEditorComponent,
    PickerComponent,
    TranslocoPipe,
    ChatAudioPlayerComponent,
    PhonePlusPipe,
    WaFormatPipe,
    AccountChipComponent,
  ],
  templateUrl: './conversation-panel.html',
  styleUrl: './conversation-panel.css',
})
export class ConversationPanelComponent {
  protected readonly chatStore = inject(ChatStore);
  protected readonly accountsStore = inject(InboxAccountsStore);

  /** Cuenta por donde llegó el chat abierto. */
  protected readonly chatAccount = computed(() => {
    const chat = this.chatStore.selectedChat();
    return chat ? this.accountsStore.accountFor(chat) : null;
  });

  /** Cuenta por donde sale la respuesta (la del chat, o la principal si esa
   *  solo recibe, como el número de Avisos). */
  protected readonly replyAccount = computed(() => {
    const chat = this.chatStore.selectedChat();
    return chat ? this.accountsStore.sendingAccountFor(chat) : null;
  });

  /** Otros chats del MISMO cliente de WhatsApp por otro número de la tienda. */
  protected readonly sameCustomerElsewhere = computed(() => {
    const chat = this.chatStore.selectedChat();
    if (!chat || chat.channel !== 'whatsapp') return [];
    const digits = (chat.customerPhone ?? '').replace(/\D/g, '');
    return this.chatStore
      .chats()
      .filter(
        (c) =>
          c.id !== chat.id &&
          c.channel === 'whatsapp' &&
          c.channelAccountId !== chat.channelAccountId &&
          ((!!digits && (c.customerPhone ?? '').replace(/\D/g, '') === digits) ||
            (!!chat.externalUserId && c.externalUserId === chat.externalUserId))
      )
      .map((c) => ({ chat: c, account: this.accountsStore.accountFor(c) }))
      .filter((x): x is { chat: typeof chat; account: NonNullable<typeof x.account> } => !!x.account);
  });
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly messageInput = signal('');

  // ------------------------------------------------------------ agente IA ---
  private readonly agentStore = inject(InboxAgentStore);
  private readonly agentService = inject(InboxAgentService);
  /** El agente está activo para la tienda y responde en el canal de este chat. */
  protected readonly agentAvailable = computed(() => {
    const chat = this.chatStore.selectedChat();
    if (!chat || !this.agentStore.isActive()) return false;
    return this.agentStore.activeChannels().includes(chat.channel);
  });
  /** Hay texto en el composer de un chat con el agente encendido → el agente
   *  espera (banner + `inbox_agent_hold` renovado cada AGENT_HOLD_PING_MS). */
  protected readonly agentHolding = computed(
    () =>
      this.agentAvailable() &&
      !!this.chatStore.selectedChat()?.agentEnabled &&
      this.composerMode() === 'message' &&
      !!this.messageInput().trim()
  );
  private readonly confirmDialog = inject(ConfirmDialogService);

  /** Interruptor "Agente IA" del header. Al prenderlo en un chat donde el
   *  agente puede retomar (WhatsApp de la tienda de soporte, trigger
   *  chats_agent_resume_reply) y el cliente quedó esperando, primero se
   *  pregunta si el agente le responde ya o solo queda encendido para el
   *  próximo mensaje. Cerrar el modal deja el interruptor como estaba. */
  protected async toggleAgent(): Promise<void> {
    const chat = this.chatStore.selectedChat();
    if (!chat) return;
    if (chat.agentEnabled) {
      await this.chatStore.setAgentEnabled(chat.id, false);
      return;
    }
    if (!this.canResumeAgent()) {
      await this.chatStore.setAgentEnabled(chat.id, true);
      return;
    }
    const resume = await this.askAgentResume();
    if (resume === null) return;
    // Pudo cambiar de chat o alguien lo prendió mientras el modal estaba abierto.
    const current = this.chatStore.chats().find((c) => c.id === chat.id);
    if (!current || current.agentEnabled) return;
    await this.chatStore.setAgentEnabled(chat.id, true, resume);
    if (this.chatStore.chats().find((c) => c.id === chat.id)?.agentEnabled) {
      if (resume) this.toast.success('Otto retomó la conversación y le va a responder al cliente.');
      else this.toast.success('Otto quedó encendido. Responde desde el próximo mensaje del cliente.');
    }
  }

  /** El agente retoma solo en WhatsApp de la tienda de soporte (mismas
   *  condiciones que el trigger) y solo si el último mensaje es del cliente. */
  private canResumeAgent(): boolean {
    const chat = this.chatStore.selectedChat();
    if (!chat || chat.channel !== 'whatsapp' || !this.agentStore.isSupport()) return false;
    const last = [...this.chatStore.messages()].reverse().find((m) => !m.isInternal);
    return !!last && !last.isMine;
  }

  /** true = que retome, false = solo encender, null = cerró el modal. El
   *  modal solo sale en la tienda de soporte, donde el agente es Otto. */
  private askAgentResume(): Promise<boolean | null> {
    return new Promise((resolve) => {
      let answered = false;
      this.confirmDialog
        .info({
          headerLabel: '¿Quieres que Otto retome la conversación?',
          contentLabel:
            'El cliente está esperando respuesta. Si eliges <b>Sí</b>, Otto lee la conversación y le responde a su último mensaje. Si eliges <b>No</b>, Otto queda encendido y responde desde el próximo mensaje del cliente.',
          acceptLabel: 'Sí, que responda',
          rejectLabel: 'No, solo encender',
        })
        .subscribe({
          next: (r) => {
            answered = true;
            resolve(r.isRight());
          },
          complete: () => {
            if (!answered) resolve(null);
          },
        });
    });
  }

  private agentHoldChatId: number | null = null;
  private agentHoldTimer: ReturnType<typeof setInterval> | null = null;
  private static readonly AGENT_HOLD_SECONDS = 15;
  private static readonly AGENT_HOLD_PING_MS = 5000;

  /** Conversación cuyo borrador está cargado en el composer ahora mismo. */
  private draftChatId: number | null = null;
  private readonly DRAFT_PREFIX = 'catalogohoy:chat-draft:';

  /** Abrir la ficha del cliente como overlay (solo móvil, botón ⓘ del header). */
  public readonly infoClick = output<void>();

  /** Ficha del cliente visible en desktop (columna derecha) — el header pinta
   *  el toggle activo/inactivo según esto. */
  public readonly fichaVisible = input(true);
  /** Colapsar/expandir la ficha en desktop (botón del header). */
  public readonly toggleFicha = output<void>();

  // -------------------------------------------- canal desvinculado (solo lectura) ---
  private readonly whatsAppStore = inject(WhatsAppStore);
  private readonly whatsAppService = inject(WhatsAppService);
  private readonly tenantStore = inject(TenantStore);

  /** Conexión de IG/TikTok/Messenger (null = aún no consultado → no bloquear). */
  private readonly igConnected = signal<boolean | null>(null);
  private readonly ttConnected = signal<boolean | null>(null);
  private readonly fbConnected = signal<boolean | null>(null);

  /** Ventana de servicio de WhatsApp (24h) cerrada: el último mensaje ENTRANTE
   *  del cliente fue hace más de 24h (o no hay ninguno). Fuera de esa ventana
   *  Meta rechaza el texto libre y hay que usar una plantilla. Solo aplica a
   *  WhatsApp. */
  protected readonly windowClosed = computed(() => {
    const chat = this.chatStore.selectedChat();
    if (!chat || chat.channel !== 'whatsapp') return false;
    const lastInbound = this.chatStore
      .messages()
      .filter((m) => !m.isMine && !m.isInternal)
      .reduce<string | null>(
        (latest, m) => (!latest || m.createdAt > latest ? m.createdAt : latest),
        null
      );
    if (!lastInbound) return true;
    return Date.now() - new Date(lastInbound).getTime() > 24 * 60 * 60 * 1000;
  });

  /** El canal del chat abierto está desvinculado: se puede leer el historial
   *  pero no responder (el composer se reemplaza por un aviso). */
  protected readonly channelDisconnected = computed(() => {
    const chat = this.chatStore.selectedChat();
    if (!chat) return false;
    if (chat.channel === 'whatsapp') {
      return !this.whatsAppStore.isLoading() && !this.whatsAppStore.hasActiveAccount();
    }
    if (chat.channel === 'instagram') return this.igConnected() === false;
    if (chat.channel === 'tiktok') return this.ttConnected() === false;
    if (chat.channel === 'messenger') return this.fbConnected() === false;
    return false;
  });

  /** WhatsApp Cloud API text body limit. */
  protected readonly maxChars = 4096;
  protected readonly overLimit = computed(
    () => this.messageInput().length > this.maxChars
  );

  /** Composer mode: 'message' (al cliente) o 'whisper' (nota interna del equipo). */
  protected readonly composerMode = signal<'message' | 'whisper'>('message');

  setComposerMode(mode: 'message' | 'whisper'): void {
    this.composerMode.set(mode);
  }

  /** Adjuntos pendientes de enviar (imágenes o documentos), cada uno con su
   *  caption (estilo WhatsApp Web). Cada uno se manda como un mensaje separado:
   *  la Cloud API es 1 archivo por mensaje. */
  protected readonly pendingMedia = signal<PendingAttachment[]>([]);
  protected readonly maxAttachments = 10;
  /** Galería de la app (fotos de productos / subidas) abierta como picker para
   *  enviar una imagen ya hosteada, sin re-subirla. */
  protected readonly galleryOpen = signal(false);
  /** Tenant del chat abierto — para que la galería liste SUS imágenes. */
  protected readonly galleryTenantId = computed(
    () => this.chatStore.selectedChat()?.tenantId ?? null
  );
  /** Overlay "soltá el archivo" mientras se arrastra algo sobre el composer. */
  protected readonly isDraggingFile = signal(false);
  private readonly maxImageBytes = 5 * 1024 * 1024;
  private readonly maxDocBytes = 25 * 1024 * 1024;
  /** Imagen mostrada en grande en el overlay de preview. */
  protected readonly activeIndex = signal(0);
  protected readonly activeItem = computed(
    () => this.pendingMedia()[this.activeIndex()] ?? null
  );

  private readonly messagesContainer =
    viewChild<ElementRef<HTMLDivElement>>('messagesContainer');

  /** Textarea del composer — auto-alto (crece con el texto). */
  private readonly composerTextarea =
    viewChild<ElementRef<HTMLTextAreaElement>>('composerTextarea');

  /** Whether the view is pinned to the bottom (so new content auto-scrolls). */
  private stickToBottom = true;
  private listenersAttached = false;

  constructor() {
    // Agente IA: config de la tienda (interruptor del header) y "estoy
    // escribiendo" mientras haya texto en el composer.
    this.agentStore.load();
    effect(() => {
      const holding = this.agentHolding();
      const chatId = this.chatStore.selectedChat()?.id ?? null;
      untracked(() => this.syncAgentHold(holding ? chatId : null));
    });
    this.destroyRef.onDestroy(() => this.syncAgentHold(null));

    // Estado de conexión de IG/TikTok (una consulta) para el modo solo lectura.
    this.tenantStore.getTenantIdAsync().then(async (tenantId) => {
      if (!tenantId) return;
      const [ig, tt, fb] = await Promise.all([
        this.whatsAppService.getInstagramAccount(tenantId),
        this.whatsAppService.getTikTokAccount(tenantId),
        this.whatsAppService.getMessengerAccount(tenantId),
      ]);
      if (ig.isRight()) this.igConnected.set(ig.value !== null);
      if (tt.isRight()) this.ttConnected.set(tt.value !== null);
      if (fb.isRight()) this.fbConnected.set(fb.value !== null);
    });

    // New message → scroll to the bottom if we're pinned there.
    effect(() => {
      const msgs = this.chatStore.messages();
      if (msgs.length > 0 && this.stickToBottom) {
        setTimeout(() => this.scrollToBottom(), 0);
      }
    });

    // Auto-alto del composer: crece con el texto hasta el máximo del CSS
    // (min-h-[5rem] / max-h-40); de ahí el scroll interno toma el resto. Se
    // re-mide al escribir, al insertar una respuesta rápida y al limpiar tras
    // enviar (todo pasa por el signal messageInput).
    effect(() => {
      this.messageInput();
      const el = this.composerTextarea()?.nativeElement;
      if (!el) return;
      requestAnimationFrame(() => {
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      });
    });

    // Attach scroll/load listeners once the container exists. The 'load' (capture)
    // re-scrolls when an image finishes loading — its height isn't known when the
    // message is appended, so a single scroll would stop short of the bottom.
    effect(() => {
      const el = this.messagesContainer()?.nativeElement;
      if (!el || this.listenersAttached) return;
      this.listenersAttached = true;
      el.addEventListener('scroll', this.onScroll, { passive: true });
      el.addEventListener('load', this.onMediaLoad, true);
      el.addEventListener('click', this.onThreadClick);
      this.destroyRef.onDestroy(() => {
        el.removeEventListener('scroll', this.onScroll);
        el.removeEventListener('load', this.onMediaLoad, true);
        el.removeEventListener('click', this.onThreadClick);
      });
    });

    // Borrador por conversación: guarda lo que estás escribiendo (por chatId, en
    // localStorage) y lo restaura al volver — aunque cambies de chat o salgas del
    // módulo. Al cambiar de chat: guarda el del anterior y carga el del nuevo.
    effect(() => {
      const chatId = this.chatStore.selectedChat()?.id ?? null;
      if (chatId === this.draftChatId) return;
      if (this.draftChatId != null) {
        this.persistDraft(this.draftChatId, untracked(() => this.messageInput()));
      }
      this.draftChatId = chatId;
      this.closeSlashMenu();
      this.slashDismissedAt = -1;
      this.messageInput.set(chatId != null ? this.readDraft(chatId) : '');
    });

    // Guarda en vivo mientras escribís (así sobrevive salir del módulo sin
    // cambiar de chat). Al enviar deja '' → borra el borrador.
    effect(() => {
      const text = this.messageInput();
      if (this.draftChatId != null) this.persistDraft(this.draftChatId, text);
    });

    // Guardado final al destruirse (salir del módulo), por las dudas.
    this.destroyRef.onDestroy(() => {
      if (this.draftChatId != null) {
        this.persistDraft(this.draftChatId, this.messageInput());
      }
    });
  }

  /** Mantiene `chats.agent_hold_until` del chat donde estás escribiendo
   *  (null = nadie): libera el anterior y renueva el actual cada pocos segundos. */
  private syncAgentHold(chatId: number | null): void {
    if (chatId === this.agentHoldChatId) return;
    if (this.agentHoldTimer) clearInterval(this.agentHoldTimer);
    this.agentHoldTimer = null;
    if (this.agentHoldChatId != null) this.agentService.hold(this.agentHoldChatId, 0);
    this.agentHoldChatId = chatId;
    if (chatId == null) return;
    const ping = () => this.agentService.hold(chatId, ConversationPanelComponent.AGENT_HOLD_SECONDS);
    ping();
    this.agentHoldTimer = setInterval(ping, ConversationPanelComponent.AGENT_HOLD_PING_MS);
  }

  private draftKey(chatId: number): string {
    return `${this.DRAFT_PREFIX}${chatId}`;
  }
  /** Lee el borrador guardado de una conversación (vacío si no hay). */
  private readDraft(chatId: number): string {
    try {
      return localStorage.getItem(this.draftKey(chatId)) ?? '';
    } catch {
      return '';
    }
  }
  /** Guarda (o borra, si quedó vacío) el borrador de una conversación. */
  private persistDraft(chatId: number, text: string): void {
    try {
      if (text.trim()) localStorage.setItem(this.draftKey(chatId), text);
      else localStorage.removeItem(this.draftKey(chatId));
    } catch {
      /* localStorage lleno/bloqueado — no romper el chat */
    }
  }

  private readonly onScroll = (): void => {
    const el = this.messagesContainer()?.nativeElement;
    if (!el) return;
    this.stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  /** When an image finishes loading and we were pinned to the bottom, re-scroll. */
  private readonly onMediaLoad = (): void => {
    if (this.stickToBottom) this.scrollToBottom();
  };

  /** Copiar al portapapeles el enlace del botón "copiar" que acompaña a cada URL
   *  detectada en un mensaje. El <a> abre solo; el botón necesita este handler
   *  (delegado) porque el contenido de la burbuja se pinta vía [innerHTML]. */
  private readonly onThreadClick = (event: Event): void => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('.wa-copy');
    if (!btn) return;
    event.preventDefault();
    const url = btn.dataset['url'];
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => this.toast.success('Enlace copiado'),
      () => this.toast.warning('No se pudo copiar el enlace')
    );
  };

  private scrollToBottom() {
    const el = this.messagesContainer()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  onKeydown(event: KeyboardEvent) {
    // Menú "/" de respuestas rápidas abierto: flechas navegan, Enter/Tab
    // insertan, Escape cierra. Sin coincidencias, Enter envía como siempre.
    if (this.slashQuery() !== null && !event.isComposing) {
      const items = this.slashMatches();
      if (event.key === 'Escape') {
        event.preventDefault();
        this.slashDismissedAt = this.slashStart;
        this.closeSlashMenu();
        return;
      }
      if (items.length) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          this.slashIndex.set((this.slashIndex() + step + items.length) % items.length);
          this.scrollSlashItemIntoView();
          return;
        }
        if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
          event.preventDefault();
          this.applySlashReply(items[this.slashIndex()] ?? items[0]);
          return;
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.send();
    }
  }

  send() {
    this.closeSlashMenu();
    // Canal desvinculado → conversación en solo lectura.
    if (this.channelDisconnected()) return;
    // Al enviar siempre volvemos al fondo.
    this.stickToBottom = true;
    if (this.chatStore.isSendingMessage() || this.overLimit()) return;

    // Susurro: nota interna del equipo (solo texto, no se envía al cliente).
    if (this.composerMode() === 'whisper') {
      const note = this.messageInput().trim();
      if (!note) return;
      this.chatStore.sendInternalNote(note);
      this.messageInput.set('');
      return;
    }

    // Ventana de servicio de WhatsApp (24h) cerrada → Meta no entrega texto
    // libre ni media; hay que usar una plantilla aprobada. Bloqueamos el envío
    // (el banner ya explica el motivo y ofrece "Crear plantilla").
    if (this.windowClosed()) return;

    const media = this.pendingMedia();
    if (media.length) {
      // Cada imagen es un mensaje aparte, con su propio caption.
      media.forEach((m) => this.chatStore.sendMedia(m.file, m.caption.trim()));
      this.clearAttachments();
      return;
    }
    const content = this.messageInput().trim();
    if (!content) return;
    this.chatStore.sendMessage(content);
    this.messageInput.set('');
  }

  /** Caption de la imagen activa en el overlay. */
  setActiveCaption(text: string): void {
    const idx = this.activeIndex();
    this.pendingMedia.update((list) =>
      list.map((m, i) => (i === idx ? { ...m, caption: text } : m))
    );
  }

  /** Editor de imagen (recortar, rotar, dibujar, texto) abierto sobre el
   *  adjunto activo, estilo WhatsApp Business Web. */
  protected readonly editorOpen = signal(false);
  protected readonly editorTool = signal<ImageEditorTool>('crop');

  openEditor(tool: ImageEditorTool): void {
    if (this.activeItem()?.kind !== 'image') return;
    this.editorTool.set(tool);
    this.editorOpen.set(true);
  }

  /** Reemplaza la imagen activa por la editada (conservando el original). */
  onEditorDone(result: ImageEditorResult): void {
    const idx = this.activeIndex();
    this.pendingMedia.update((list) =>
      list.map((m, i) => {
        if (i !== idx) return m;
        const original = m.original ?? m.file;
        const unchanged = result.file === original;
        if (result.file === m.file) {
          return {
            ...m,
            original: unchanged ? undefined : original,
            editState: unchanged ? undefined : result.state,
          };
        }
        URL.revokeObjectURL(m.preview);
        return {
          ...m,
          file: result.file,
          name: result.file.name,
          preview: URL.createObjectURL(result.file),
          original: unchanged ? undefined : original,
          editState: unchanged ? undefined : result.state,
        };
      })
    );
    this.editorOpen.set(false);
  }

  /** Descarga la imagen activa del overlay (es un object URL local). */
  downloadActive(): void {
    const item = this.activeItem();
    if (!item) return;
    const link = document.createElement('a');
    link.href = item.preview;
    link.download = item.file.name || 'imagen';
    link.click();
  }

  /** Quita la imagen activa del overlay. */
  removeActive(): void {
    const idx = this.activeIndex();
    const item = this.pendingMedia()[idx];
    if (item) URL.revokeObjectURL(item.preview);
    this.pendingMedia.update((list) => list.filter((_, i) => i !== idx));
    const len = this.pendingMedia().length;
    if (idx >= len) this.activeIndex.set(Math.max(0, len - 1));
  }

  /** Descarta todos los adjuntos (cerrar el overlay sin enviar). */
  closePreview(): void {
    this.clearAttachments();
  }

  /** Imagen elegida de la galería de la app → se envía directo (ya está
   *  hosteada, no se re-sube). Cierra el picker. */
  onGallerySelected(url: string): void {
    this.galleryOpen.set(false);
    this.chatStore.sendMediaFromUrl(url);
  }

  private clearAttachments(): void {
    this.editorOpen.set(false);
    for (const m of this.pendingMedia()) URL.revokeObjectURL(m.preview);
    this.pendingMedia.set([]);
    this.activeIndex.set(0);
  }

  /** Quick-reply popover state + insertion. */
  protected readonly quickRepliesOpen = signal(false);

  /** Formulario de crear/editar respuesta rápida (null = viendo la lista). */
  protected readonly qrForm = signal<{
    id: number | null;
    shortcut: string;
    content: string;
  } | null>(null);
  protected readonly qrSaving = signal(false);

  startNewQuickReply(): void {
    this.qrForm.set({ id: null, shortcut: '', content: '' });
  }

  editQuickReply(qr: { id: number; shortcut: string; content: string }, event: Event): void {
    event.stopPropagation();
    this.qrForm.set({ id: qr.id, shortcut: qr.shortcut, content: qr.content });
  }

  setQrField(field: 'shortcut' | 'content', value: string): void {
    const form = this.qrForm();
    if (form) this.qrForm.set({ ...form, [field]: value });
  }

  async saveQuickReply(): Promise<void> {
    const form = this.qrForm();
    if (!form || !form.shortcut.trim() || !form.content.trim() || this.qrSaving()) {
      return;
    }
    this.qrSaving.set(true);
    const ok = await this.chatStore.saveQuickReply(form);
    this.qrSaving.set(false);
    if (ok) this.qrForm.set(null);
  }

  removeQuickReply(id: number, event: Event): void {
    event.stopPropagation();
    this.chatStore.deleteQuickReply(id);
  }

  toggleQuickReplies(event: Event): void {
    event.stopPropagation();
    this.emojiPickerOpen.set(false);
    this.qrForm.set(null);
    this.quickRepliesOpen.update((v) => !v);
  }

  insertQuickReply(content: string): void {
    this.messageInput.set(content);
    this.quickRepliesOpen.set(false);
  }

  // ------------------------------------------- "/" respuestas rápidas ---
  // Como WhatsApp Business: escribir "/" al inicio del mensaje o después de un
  // espacio abre un menú con las respuestas rápidas; lo que sigue al "/" filtra
  // por atajo (y por texto). Elegir una reemplaza "/atajo" por su contenido.

  /** Texto escrito después del "/" (null = menú cerrado). */
  protected readonly slashQuery = signal<string | null>(null);
  /** Posición del "/" dentro del textarea. */
  private slashStart = -1;
  /** "/" que el usuario cerró con Escape: no se reabre hasta que lo borre. */
  private slashDismissedAt = -1;
  /** Ítem resaltado en el menú. */
  protected readonly slashIndex = signal(0);
  private readonly slashList =
    viewChild<ElementRef<HTMLDivElement>>('slashList');

  protected readonly slashMatches = computed(() => {
    const q = this.slashQuery();
    if (q === null) return [];
    const replies = this.chatStore.quickReplies();
    const needle = normalizeForSearch(q);
    if (!needle) return replies;
    const prefix: typeof replies = [];
    const rest: typeof replies = [];
    for (const qr of replies) {
      const shortcut = normalizeForSearch(qr.shortcut);
      if (shortcut.startsWith(needle)) prefix.push(qr);
      else if (
        shortcut.includes(needle) ||
        normalizeForSearch(qr.content).includes(needle)
      ) {
        rest.push(qr);
      }
    }
    return [...prefix, ...rest];
  });

  /** Recalcula el menú según el texto y la posición del cursor. Se llama al
   *  escribir, al mover el cursor (click/flechas) y al hacer foco. */
  updateSlashMenu(): void {
    const el = this.composerTextarea()?.nativeElement;
    if (!el || el.selectionStart !== el.selectionEnd) {
      this.closeSlashMenu();
      return;
    }
    const caret = el.selectionStart ?? 0;
    const before = el.value.slice(0, caret);
    const match = /(^|\s)\/([^\s/]*)$/.exec(before);
    if (!match) {
      this.slashDismissedAt = -1;
      this.closeSlashMenu();
      return;
    }
    const query = match[2];
    const start = caret - query.length - 1;
    if (start === this.slashDismissedAt) return;
    if (this.slashQuery() !== query || this.slashStart !== start) {
      this.slashIndex.set(0);
    }
    this.slashStart = start;
    this.slashQuery.set(query);
  }

  /** Mover el cursor con el teclado (←/→/Inicio/Fin) también abre/cierra el
   *  menú; las teclas que el menú ya maneja no recalculan. */
  onComposerKeyup(event: KeyboardEvent): void {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      this.updateSlashMenu();
    }
  }

  closeSlashMenu(): void {
    if (this.slashQuery() === null) return;
    this.slashQuery.set(null);
    this.slashStart = -1;
    this.slashIndex.set(0);
  }

  /** Reemplaza "/consulta" por el contenido de la respuesta y deja el cursor
   *  justo después del texto insertado. */
  applySlashReply(qr: { content: string }): void {
    const el = this.composerTextarea()?.nativeElement;
    const value = this.messageInput();
    const start = this.slashStart;
    if (start < 0) return;
    const end = el?.selectionStart ?? start + 1 + (this.slashQuery()?.length ?? 0);
    const next = value.slice(0, start) + qr.content + value.slice(end);
    const caret = start + qr.content.length;
    this.messageInput.set(next);
    this.closeSlashMenu();
    if (el) {
      // Sincroniza el DOM ya (ngModel actualiza en el próximo ciclo) para
      // poder ubicar el cursor.
      el.value = next;
      el.focus();
      el.setSelectionRange(caret, caret);
    }
  }

  private scrollSlashItemIntoView(): void {
    requestAnimationFrame(() => {
      const list = this.slashList()?.nativeElement;
      const item = list?.querySelector<HTMLElement>(
        `[data-slash-index="${this.slashIndex()}"]`
      );
      item?.scrollIntoView({ block: 'nearest' });
    });
  }

  formatTime(dateStr: string): string {
    return new Date(dateStr).toLocaleTimeString('es', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  }

  /** WhatsApp-style grouping: a message starts a new group when the previous one
   *  is from a different sender or >3 min earlier; it ends a group when the next
   *  one differs likewise. Only group-end bubbles show the time. */
  private gapMin(a: string, b: string): number {
    return Math.abs(new Date(b).getTime() - new Date(a).getTime()) / 60000;
  }

  isGroupStart(msgs: ChatMessage[], i: number): boolean {
    if (i === 0) return true;
    const prev = msgs[i - 1];
    const cur = msgs[i];
    return (
      prev.isMine !== cur.isMine || this.gapMin(prev.createdAt, cur.createdAt) > 3
    );
  }

  isGroupEnd(msgs: ChatMessage[], i: number): boolean {
    if (i === msgs.length - 1) return true;
    const next = msgs[i + 1];
    const cur = msgs[i];
    return (
      next.isMine !== cur.isMine || this.gapMin(cur.createdAt, next.createdAt) > 3
    );
  }

  formatDayLabel(day: string): string {
    const date = new Date(day + 'T12:00:00');
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return 'Hoy';
    if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
    return date.toLocaleDateString('es', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  initials(name: string): string {
    return name
      .split(' ')
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }

  /** Emoji picker (Apple set) state + insertion. */
  protected readonly emojiPickerOpen = signal(false);

  toggleEmojiPicker(event: Event): void {
    event.stopPropagation();
    this.emojiPickerOpen.update((v) => !v);
  }

  /** Append the selected emoji to the message draft (keeps the picker open so
   *  the user can add several). */
  addEmoji(event: { emoji: { native: string } }): void {
    this.messageInput.update((v) => v + (event.emoji?.native ?? ''));
  }

  /** Menú "+" de adjuntar (estilo Claude): elegir entre subir un archivo del
   *  dispositivo o buscar en la galería de la app. */
  protected readonly attachMenuOpen = signal(false);

  toggleAttachMenu(event: Event): void {
    event.stopPropagation();
    this.emojiPickerOpen.set(false);
    this.quickRepliesOpen.set(false);
    this.attachMenuOpen.update((v) => !v);
  }

  /** Close each popover when the click lands outside *its own* wrapper (not just
   *  outside the whole panel) so clicking the messages/area also dismisses it. */
  @HostListener('document:click', ['$event'])
  closePopovers(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (this.emojiPickerOpen() && !target.closest('.emoji-popover-wrap')) {
      this.emojiPickerOpen.set(false);
    }
    if (this.quickRepliesOpen() && !target.closest('.qr-popover-wrap')) {
      this.quickRepliesOpen.set(false);
    }
    if (this.attachMenuOpen() && !target.closest('.attach-popover-wrap')) {
      this.attachMenuOpen.set(false);
    }
    if (
      this.slashQuery() !== null &&
      !target.closest('.slash-menu-wrap') &&
      target !== this.composerTextarea()?.nativeElement
    ) {
      this.closeSlashMenu();
    }
  }

  // ------------------------------------------------------ quoted replies ---

  /** Resolve the message a given message is replying to (from the loaded set). */
  quotedOf(msg: ChatMessage): ChatMessage | undefined {
    if (!msg.replyToMessageId) return undefined;
    return this.chatStore
      .messages()
      .find((m) => m.id === msg.replyToMessageId);
  }

  /** Label for the quoted message's author. */
  quotedAuthor(q: ChatMessage): string {
    return q.isMine
      ? 'Tú'
      : this.chatStore.selectedChat()?.customerName || 'Cliente';
  }

  /** Short preview text for a quoted message. */
  quotedText(q: ChatMessage): string {
    if (q.type === 'image') {
      return q.content && q.content !== '📷 Imagen' ? q.content : '📷 Imagen';
    }
    return q.content;
  }

  /** Start composing a quoted reply to a (persisted) message. */
  startReply(msg: ChatMessage): void {
    if (msg.id <= 0) return;
    this.chatStore.setReplyingTo(msg);
  }

  cancelReply(): void {
    this.chatStore.setReplyingTo(null);
  }

  /** Adjuntar desde el selector de archivos (imágenes o documentos). */
  onAttachFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.addFiles(files);
  }

  /** Adjuntar archivos soltados desde el escritorio (drag & drop). */
  onDropFiles(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingFile.set(false);
    if (this.composerMode() === 'whisper') return;
    this.addFiles(Array.from(event.dataTransfer?.files ?? []));
  }

  /** Pegar (Ctrl/Cmd+V) una imagen o archivo en el composer lo adjunta como
   *  multimedia — igual que arrastrarlo o usar el clip. Si el portapapeles trae
   *  solo texto, se deja el pegado normal. */
  onPasteComposer(event: ClipboardEvent): void {
    if (this.composerMode() === 'whisper') return;
    const files = Array.from(event.clipboardData?.items ?? [])
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter((f): f is File => f !== null);
    if (!files.length) return;
    event.preventDefault();
    this.addFiles(files);
  }

  onDragOverComposer(event: DragEvent): void {
    if (this.composerMode() === 'whisper') return;
    event.preventDefault();
    this.isDraggingFile.set(true);
  }

  onDragLeaveComposer(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingFile.set(false);
  }

  /** Valida y agrega adjuntos: imágenes (≤5 MB) o documentos (≤25 MB). El tipo
   *  real (image/document) lo resuelve el store al enviar según el mime. */
  private addFiles(files: File[]): void {
    if (!files.length) return;
    const current = this.pendingMedia();
    const room = this.maxAttachments - current.length;
    if (room <= 0) {
      this.toast.warning(`Máximo ${this.maxAttachments} archivos.`);
      return;
    }

    const added: PendingAttachment[] = [];
    let skipped = false;
    for (const file of files) {
      if (added.length >= room) {
        skipped = true;
        break;
      }
      const isImage = file.type.startsWith('image/');
      // Video/audio no se envían desde el composer (WhatsApp usa otro tipo).
      const isAvMedia =
        file.type.startsWith('video/') || file.type.startsWith('audio/');
      const limit = isImage ? this.maxImageBytes : this.maxDocBytes;
      if (isAvMedia || file.size > limit) {
        skipped = true;
        continue;
      }
      added.push({
        file,
        preview: URL.createObjectURL(file),
        caption: '',
        kind: isImage ? 'image' : 'document',
        name: file.name,
      });
    }
    if (added.length) {
      const wasEmpty = current.length === 0;
      this.pendingMedia.set([...current, ...added]);
      if (wasEmpty) this.activeIndex.set(0);
    }
    if (skipped) {
      this.toast.warning(
        'Algunos archivos se omitieron (imágenes ≤ 5 MB o documentos ≤ 25 MB).'
      );
    }
  }

  /** Logo oficial (SVG) + etiqueta de un documento según su extensión (nombre o
   *  URL de storage). Sirve tanto para nombres reales (productos.xlsx) como para
   *  URLs donde el "tail" es el mime de WhatsApp (…spreadsheetml.sheet). Se usa
   *  en el preview del composer y en las burbujas. */
  protected docMeta(nameOrUrl: string | null | undefined): {
    logo: string;
    label: string;
  } {
    const clean = (nameOrUrl ?? '').toLowerCase().split('?')[0].split('#')[0];
    const ext = clean.includes('.') ? clean.split('.').pop()! : '';
    const has = (s: string) => clean.includes(s);
    const base = '/images/filetypes/';
    if (['xlsx', 'xls', 'xlsm', 'sheet'].includes(ext) || has('spreadsheetml') || has('ms-excel'))
      return { logo: base + 'excel.svg', label: 'Excel' };
    if (ext === 'csv') return { logo: base + 'sheets.svg', label: 'CSV' };
    if (ext === 'ods') return { logo: base + 'sheets.svg', label: 'Hoja de cálculo' };
    if (ext === 'pdf' || has('/pdf')) return { logo: base + 'pdf.svg', label: 'PDF' };
    if (['doc', 'docx', 'odt', 'rtf'].includes(ext) || has('wordprocessingml') || has('msword'))
      return { logo: base + 'word.svg', label: 'Word' };
    if (['ppt', 'pptx', 'odp'].includes(ext) || has('presentationml') || has('powerpoint'))
      return { logo: base + 'ppt.svg', label: 'PowerPoint' };
    return { logo: base + 'doc.svg', label: 'Documento' };
  }

  /** Tamaño legible (KB/MB) para el preview de documentos. */
  protected formatBytes(bytes: number): string {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
}

/** Minúsculas y sin tildes, para filtrar "/envio" ≈ "/envío". */
function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
