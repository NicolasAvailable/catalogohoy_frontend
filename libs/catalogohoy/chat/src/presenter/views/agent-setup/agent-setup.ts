import { NgClass } from '@angular/common';
import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { PlanStore } from '@catalogohoy/plan';
import { ProfileStore } from '@catalogohoy/profile';
import { TeamStore } from '@catalogohoy/teams';
import { getTenantSlugFromUrl, TenantStore } from '@catalogohoy/tenant';
import { WhatsAppService, WhatsAppStore } from '@catalogohoy/whatsapp';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { ButtonComponent, IconComponent, ToggleComponent } from '@ui';
import {
  AGENT_TRAITS,
  AgentChannel,
  AgentHandoff,
  AgentKnowledge,
  AgentResponseLength,
  AgentTestMessage,
  BUILTIN_HANDOFFS,
  canConnectChannels,
  KNOWLEDGE_KINDS,
  KnowledgeKind,
  SUGGESTED_TEST_QUESTIONS,
  SUPPORT_TENANT_ID,
  TEST_PHONE_COUNTRIES,
} from '../../../domain';
import { InboxAgentService } from '../../../infrastructure/inbox-agent.service';
import { InboxAgentStore } from '../../../infrastructure/inbox-agent.store';
import { WaFormatPipe } from '../../components/wa-format.pipe';

interface StepDef {
  n: number;
  label: string;
}

/**
 * Configurar el agente IA de la bandeja (estilo Tiendanube): 5 pasos
 * Personalización → Biblioteca → Atención humana → Probar → Conectar.
 * Cada paso guarda al avanzar, así se puede retomar. Una vez hecho, se vuelve
 * a abrir desde los 3 puntos de la lista de chats ("Configurar agente").
 */
@Component({
  selector: 'lib-agent-setup',
  standalone: true,
  imports: [FormsModule, NgClass, RouterLink, TranslocoPipe, ButtonComponent, IconComponent, ToggleComponent, WaFormatPipe],
  host: { class: 'flex-1 flex flex-col min-h-0 overflow-y-auto bg-lino-400' },
  templateUrl: './agent-setup.html',
})
export class AgentSetupComponent implements OnInit {
  protected readonly store = inject(InboxAgentStore);
  private readonly service = inject(InboxAgentService);
  private readonly tenantStore = inject(TenantStore);
  private readonly planStore = inject(PlanStore);
  private readonly teamStore = inject(TeamStore);
  private readonly profileStore = inject(ProfileStore);
  private readonly whatsAppStore = inject(WhatsAppStore);
  private readonly whatsAppService = inject(WhatsAppService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly steps: StepDef[] = [
    { n: 1, label: 'Personalización' },
    { n: 2, label: 'Biblioteca' },
    { n: 3, label: 'Atención humana' },
    { n: 4, label: 'Probar' },
    { n: 5, label: 'Conectar' },
  ];
  protected readonly step = signal(1);
  /** Paso más alto al que llegó (los anteriores se pueden visitar). */
  protected readonly reached = signal(1);

  protected readonly locked = computed(() => {
    const slug = getTenantSlugFromUrl() || this.tenantStore.tenantSlug() || '';
    const planId = this.planStore.currentPlan()?.id ?? '';
    return !!planId && !canConnectChannels(slug, planId);
  });

  // ── Paso 1: Personalización ────────────────────────────────────────────
  protected readonly allTraits = AGENT_TRAITS;
  protected readonly name = signal('Asistente');
  protected readonly traits = signal<string[]>([]);
  protected readonly personality = signal('');
  protected readonly useEmojis = signal(true);
  protected readonly responseLength = signal<AgentResponseLength>('medio');
  protected readonly traitMenuOpen = signal(false);
  protected readonly availableTraits = computed(() => this.allTraits.filter((t) => !this.traits().includes(t)));
  protected readonly lengths: { value: AgentResponseLength; label: string; lines: number }[] = [
    { value: 'corto', label: 'Corto', lines: 1 },
    { value: 'medio', label: 'Medio', lines: 2 },
    { value: 'largo', label: 'Largo', lines: 4 },
  ];

  // ── Paso 2: Biblioteca ─────────────────────────────────────────────────
  protected readonly imageReading = signal(true);
  protected readonly orderStatus = signal(true);
  protected readonly kinds = KNOWLEDGE_KINDS;
  protected readonly librarySearch = signal('');
  protected readonly connectedKnowledge = [
    { title: 'Catálogo', desc: 'Productos, precios, variantes y stock.', link: '/admin/products', linkLabel: 'productos' },
    { title: 'Medios de pago', desc: 'Los métodos de pago activos del catálogo.', link: '/admin/catalog/edit', query: { tab: 'payments' }, linkLabel: 'medios de pago' },
    { title: 'Medios de envío', desc: 'Envíos, retiro y costos configurados.', link: '/admin/catalog/edit', query: { tab: 'shipping' }, linkLabel: 'medios de envío' },
    { title: 'Información del catálogo', desc: 'Nombre, descripción, ubicación y redes.', link: '/admin/catalog/edit', query: { tab: 'general' }, linkLabel: 'información general' },
  ];
  protected readonly filteredConnected = computed(() => {
    const q = this.librarySearch().trim().toLowerCase();
    return q ? this.connectedKnowledge.filter((k) => k.title.toLowerCase().includes(q)) : this.connectedKnowledge;
  });
  protected readonly filteredKnowledge = computed(() => {
    const q = this.librarySearch().trim().toLowerCase();
    const list = this.store.knowledge();
    return q
      ? list.filter((k) => `${k.title} ${k.content} ${this.kindLabel(k.kind)}`.toLowerCase().includes(q))
      : list;
  });
  /** Panel lateral "Agregar información": 'list' = tipos; 'form' = editor. */
  protected readonly drawer = signal<'closed' | 'list' | 'form'>('closed');
  protected readonly kEditing = signal<{ id: number | null; kind: KnowledgeKind; title: string; content: string } | null>(null);
  protected readonly kSaving = signal(false);

  // ── Paso 3: Atención humana ────────────────────────────────────────────
  protected readonly handoffSearch = signal('');
  private readonly suggestedKeys = BUILTIN_HANDOFFS.filter((b) => b.suggested).map((b) => b.builtin);
  private readonly lockedKeys = BUILTIN_HANDOFFS.filter((b) => b.locked).map((b) => b.builtin);
  /** Activos o propios → "Escenarios"; sugeridos apagados → "Sugerencias". */
  protected readonly activeHandoffs = computed(() => {
    const q = this.handoffSearch().trim().toLowerCase();
    return this.store
      .handoffs()
      .filter((h) => !(this.suggestedKeys.includes(h.builtin) && !h.enabled))
      .filter((h) => !q || `${h.name} ${h.description}`.toLowerCase().includes(q));
  });
  protected readonly suggestedHandoffs = computed(() =>
    this.store.handoffs().filter((h) => this.suggestedKeys.includes(h.builtin) && !h.enabled)
  );
  protected readonly hEditing = signal<AgentHandoff | null>(null);
  protected readonly hSaving = signal(false);
  protected readonly assigneeOptions = computed(() => {
    const members = this.teamStore
      .acceptedMembers()
      .filter((m) => m.userId !== null)
      .map((m) => ({
        label: `${m.userName ?? ''} ${m.userLastName ?? ''}`.trim() || m.invitedEmail,
        value: m.userId as number,
      }));
    const profile = this.profileStore.profile();
    const myId = typeof profile.id === 'number' ? profile.id : null;
    const mine =
      myId !== null && !members.some((m) => m.value === myId)
        ? [{ label: `${profile.name?.trim() || profile.email} (Tú)`, value: myId }]
        : [];
    return [...mine, ...members];
  });

  // ── Paso 4: Probar ─────────────────────────────────────────────────────
  protected readonly testMessages = signal<AgentTestMessage[]>([]);
  protected readonly testInput = signal('');
  protected readonly testing = signal(false);
  protected readonly suggestedQuestions = SUGGESTED_TEST_QUESTIONS;
  /** Solo en la tienda de soporte (Otto): país del número del cliente de prueba. */
  protected readonly isSupportTenant = signal(false);
  protected readonly testCountries = TEST_PHONE_COUNTRIES;
  protected readonly testPhone = signal(TEST_PHONE_COUNTRIES[0].phone);
  private readonly testThread = viewChild<ElementRef<HTMLElement>>('testThread');

  // ── Paso 5: Conectar ───────────────────────────────────────────────────
  protected readonly channels = signal<AgentChannel[]>([]);
  protected readonly igConnected = signal(false);
  protected readonly ttConnected = signal(false);
  protected readonly waConnected = computed(() => this.whatsAppStore.hasActiveAccount());
  protected readonly channelCards = computed(() => [
    { key: 'whatsapp' as AgentChannel, name: 'WhatsApp', logo: '/images/whatsapp.svg', connected: this.waConnected(), soon: false },
    { key: 'instagram' as AgentChannel, name: 'Instagram', logo: '/images/instagram.svg', connected: this.igConnected(), soon: false },
    { key: 'tiktok' as AgentChannel, name: 'TikTok', logo: '/images/tiktok-logo.svg', connected: this.ttConnected(), soon: true },
  ]);
  protected readonly activating = signal(false);

  async ngOnInit(): Promise<void> {
    this.planStore.loadTenantPlanUsage();
    this.teamStore.load();
    this.whatsAppStore.loadAccounts();
    this.loadSocial();
    this.tenantStore.getTenantIdAsync().then((id) => this.isSupportTenant.set(id === SUPPORT_TENANT_ID));
    await this.store.load(true);
    const a = this.store.agent();
    if (!a) return;
    this.name.set(a.name);
    this.traits.set([...a.traits]);
    this.personality.set(a.personality);
    this.useEmojis.set(a.useEmojis);
    this.responseLength.set(a.responseLength);
    this.imageReading.set(a.imageReading);
    this.orderStatus.set(a.orderStatus);
    this.channels.set([...a.channels]);
    // Onboarding hecho → se entra libre a cualquier paso, desde el 1.
    const start = a.onboardedAt ? 1 : Math.min(Math.max(a.onboardingStep, 1), 5);
    this.step.set(start);
    this.reached.set(a.onboardedAt ? 5 : start);
  }

  private async loadSocial(): Promise<void> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;
    const [ig, tt] = await Promise.all([
      this.whatsAppService.getInstagramAccount(tenantId),
      this.whatsAppService.getTikTokAccount(tenantId),
    ]);
    this.igConnected.set(ig.isRight() && !!ig.value);
    this.ttConnected.set(tt.isRight() && !!tt.value);
  }

  // ── Navegación ─────────────────────────────────────────────────────────
  protected goTo(n: number): void {
    if (n <= this.reached()) this.step.set(n);
  }

  protected async prev(): Promise<void> {
    if (this.step() > 1) this.step.update((s) => s - 1);
  }

  protected async next(): Promise<void> {
    const current = this.step();
    if (current === 1 && !this.traits().length) {
      this.toast.warning('Elige al menos un rasgo de personalidad');
      return;
    }
    const nextStep = Math.min(current + 1, 5);
    const ok = await this.store.saveAgent({
      ...this.stepPatch(current),
      onboardingStep: Math.max(nextStep, this.store.agent()?.onboardingStep ?? 1),
    });
    if (!ok) {
      this.toast.error(new Exception('No se pudo guardar. Intenta de nuevo.'));
      return;
    }
    this.step.set(nextStep);
    this.reached.update((r) => Math.max(r, nextStep));
  }

  private stepPatch(n: number) {
    if (n === 1)
      return {
        name: this.name().trim() || 'Asistente',
        traits: this.traits(),
        personality: this.personality().trim(),
        useEmojis: this.useEmojis(),
        responseLength: this.responseLength(),
      };
    if (n === 2) return { imageReading: this.imageReading(), orderStatus: this.orderStatus() };
    return {};
  }

  // ── Paso 1 ─────────────────────────────────────────────────────────────
  protected addTrait(t: string): void {
    this.traits.update((list) => (list.includes(t) ? list : [...list, t]));
    if (!this.availableTraits().length) this.traitMenuOpen.set(false);
  }
  protected removeTrait(t: string): void {
    this.traits.update((list) => list.filter((x) => x !== t));
  }

  // ── Paso 2 ─────────────────────────────────────────────────────────────
  protected kindLabel(kind: KnowledgeKind): string {
    return this.kinds.find((k) => k.kind === kind)?.label ?? kind;
  }
  protected kindDef(kind: KnowledgeKind) {
    return this.kinds.find((k) => k.kind === kind)!;
  }
  protected openAddKnowledge(): void {
    this.kEditing.set(null);
    this.drawer.set('list');
  }
  protected pickKind(kind: KnowledgeKind): void {
    this.kEditing.set({ id: null, kind, title: kind === 'other' ? '' : this.kindLabel(kind), content: '' });
    this.drawer.set('form');
  }
  protected editKnowledge(k: AgentKnowledge): void {
    this.kEditing.set({ ...k });
    this.drawer.set('form');
  }
  protected patchK(field: 'title' | 'content', value: string): void {
    this.kEditing.update((k) => (k ? { ...k, [field]: value } : k));
  }
  protected closeDrawer(): void {
    this.drawer.set('closed');
    this.kEditing.set(null);
  }
  protected async saveKnowledge(): Promise<void> {
    const k = this.kEditing();
    if (!k || !k.content.trim()) {
      this.toast.warning('Escribe la información');
      return;
    }
    this.kSaving.set(true);
    const ok = await this.store.saveKnowledge({ ...k, title: k.title.trim() || this.kindLabel(k.kind), content: k.content.trim() });
    this.kSaving.set(false);
    if (!ok) {
      this.toast.error(new Exception('No se pudo guardar la información'));
      return;
    }
    this.toast.success('Información guardada');
    this.closeDrawer();
  }
  protected async removeKnowledge(k: AgentKnowledge): Promise<void> {
    await this.store.deleteKnowledge(k.id);
  }
  protected async toggleLibrary(field: 'imageReading' | 'orderStatus', value: boolean): Promise<void> {
    (field === 'imageReading' ? this.imageReading : this.orderStatus).set(value);
    await this.store.saveAgent({ [field]: value });
  }

  // ── Paso 3 ─────────────────────────────────────────────────────────────
  protected isLocked(h: AgentHandoff): boolean {
    return this.lockedKeys.includes(h.builtin);
  }
  protected isSuggested(h: AgentHandoff): boolean {
    return this.suggestedKeys.includes(h.builtin);
  }
  protected newHandoff(): void {
    this.hEditing.set({
      id: null,
      builtin: null,
      name: '',
      description: '',
      askBefore: false,
      question: '',
      assignToUserId: null,
      enabled: true,
      position: 0,
    });
  }
  protected editHandoff(h: AgentHandoff): void {
    this.hEditing.set({ ...h });
  }
  protected patchH<K extends keyof AgentHandoff>(field: K, value: AgentHandoff[K]): void {
    this.hEditing.update((h) => (h ? { ...h, [field]: value } : h));
  }
  protected onAssignChange(value: string): void {
    this.patchH('assignToUserId', value ? Number(value) : null);
  }
  protected async saveHandoff(): Promise<void> {
    const h = this.hEditing();
    if (!h) return;
    if (!h.name.trim() || !h.description.trim()) {
      this.toast.warning('Completa el nombre y cuándo debe transferir');
      return;
    }
    if (h.askBefore && !h.question.trim()) {
      this.toast.warning('Escribe qué debe preguntar antes de transferir');
      return;
    }
    this.hSaving.set(true);
    const ok = await this.store.saveHandoff({ ...h, name: h.name.trim(), description: h.description.trim() });
    this.hSaving.set(false);
    if (!ok) {
      this.toast.error(new Exception('No se pudo guardar el escenario'));
      return;
    }
    this.hEditing.set(null);
  }
  protected async toggleHandoff(h: AgentHandoff, enabled: boolean): Promise<void> {
    if (this.isLocked(h)) return;
    await this.store.saveHandoff({ ...h, enabled });
  }
  protected async deleteHandoff(h: AgentHandoff): Promise<void> {
    if (!h.id || h.builtin) return;
    await this.store.deleteHandoff(h.id);
    this.hEditing.set(null);
  }

  // ── Paso 4 ─────────────────────────────────────────────────────────────
  protected resetTest(): void {
    this.testMessages.set([]);
    this.testInput.set('');
  }
  /** Cambiar el país reinicia la conversación (es otro cliente). */
  protected setTestPhone(phone: string): void {
    this.testPhone.set(phone);
    this.resetTest();
  }
  protected async sendTest(text?: string): Promise<void> {
    const content = (text ?? this.testInput()).trim();
    if (!content || this.testing()) return;
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;
    this.testInput.set('');
    this.testMessages.update((m) => [...m, { role: 'user', text: content }]);
    this.scrollTest();
    this.testing.set(true);
    const result = await this.service.simulate(
      tenantId,
      this.testMessages(),
      tenantId === SUPPORT_TENANT_ID ? this.testPhone() : undefined
    );
    this.testing.set(false);
    if (result.isLeft()) {
      this.testMessages.update((m) => [...m, { role: 'assistant', text: `⚠️ ${result.value.message}` }]);
    } else {
      const r = result.value;
      this.testMessages.update((m) => [
        ...m,
        {
          role: 'assistant',
          text: r.reply,
          extras: r.extras,
          handoff: r.handoff,
          logId: r.logId,
          feedback: null,
        },
      ]);
    }
    this.scrollTest();
  }
  protected async rate(index: number, value: -1 | 1): Promise<void> {
    const msg = this.testMessages()[index];
    if (!msg?.logId) return;
    const next = msg.feedback === value ? null : value;
    this.testMessages.update((list) => list.map((m, i) => (i === index ? { ...m, feedback: next } : m)));
    await this.service.feedback(msg.logId, next);
  }
  protected copy(text: string): void {
    navigator.clipboard?.writeText(text);
    this.toast.success('Copiado');
  }
  private scrollTest(): void {
    setTimeout(() => {
      const el = this.testThread()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  // ── Paso 5 ─────────────────────────────────────────────────────────────
  protected toggleChannel(key: AgentChannel): void {
    const card = this.channelCards().find((c) => c.key === key);
    if (!card || card.soon || !card.connected) return;
    this.channels.update((list) => (list.includes(key) ? list.filter((c) => c !== key) : [...list, key]));
  }
  protected async activate(): Promise<void> {
    if (!this.channels().length) {
      this.toast.warning('Elige al menos un canal');
      return;
    }
    this.activating.set(true);
    const ok = await this.store.saveAgent({
      channels: this.channels(),
      enabled: true,
      onboardingStep: 5,
      onboardedAt: this.store.agent()?.onboardedAt ?? new Date().toISOString(),
    });
    this.activating.set(false);
    if (!ok) {
      this.toast.error(new Exception('No se pudo activar el agente'));
      return;
    }
    this.toast.success(`${this.name()} ya responde en tus chats`);
    this.router.navigate(['/admin/chat/conversations']);
  }
  protected async deactivate(): Promise<void> {
    const ok = await this.store.saveAgent({ enabled: false });
    if (ok) this.toast.success('Agente pausado en todos los chats');
  }
}
