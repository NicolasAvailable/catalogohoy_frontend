import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import {
  AgentHandoff,
  AgentKnowledge,
  AgentTestMessage,
  BUILTIN_HANDOFFS,
  InboxAgent,
  KnowledgeKind,
} from '../domain/inbox-agent';

type Row = Record<string, any>;

const toAgent = (r: Row): InboxAgent => ({
  tenantId: r['tenant_id'],
  name: r['name'] ?? 'Asistente',
  traits: r['traits'] ?? [],
  personality: r['personality'] ?? '',
  useEmojis: !!r['use_emojis'],
  responseLength: r['response_length'] ?? 'medio',
  imageReading: !!r['image_reading'],
  orderStatus: !!r['order_status'],
  channels: r['channels'] ?? [],
  enabled: !!r['enabled'],
  onboardingStep: r['onboarding_step'] ?? 1,
  onboardedAt: r['onboarded_at'] ?? null,
});

const fromAgent = (a: Partial<InboxAgent>): Row => {
  const out: Row = {};
  if (a.name !== undefined) out['name'] = a.name;
  if (a.traits !== undefined) out['traits'] = a.traits;
  if (a.personality !== undefined) out['personality'] = a.personality;
  if (a.useEmojis !== undefined) out['use_emojis'] = a.useEmojis;
  if (a.responseLength !== undefined) out['response_length'] = a.responseLength;
  if (a.imageReading !== undefined) out['image_reading'] = a.imageReading;
  if (a.orderStatus !== undefined) out['order_status'] = a.orderStatus;
  if (a.channels !== undefined) out['channels'] = a.channels;
  if (a.enabled !== undefined) out['enabled'] = a.enabled;
  if (a.onboardingStep !== undefined) out['onboarding_step'] = a.onboardingStep;
  if (a.onboardedAt !== undefined) out['onboarded_at'] = a.onboardedAt;
  return out;
};

const toHandoff = (r: Row): AgentHandoff => ({
  id: r['id'],
  builtin: r['builtin'] ?? null,
  name: r['name'],
  description: r['description'] ?? '',
  askBefore: !!r['ask_before'],
  question: r['question'] ?? '',
  assignToUserId: r['assign_to_user_id'] ?? null,
  enabled: !!r['enabled'],
  position: r['position'] ?? 0,
});

/** Datos del agente IA de la bandeja (config, biblioteca, escenarios de
 *  transferencia, chat de prueba e interruptor por conversación). */
@Injectable({ providedIn: 'root' })
export class InboxAgentService {
  private readonly client = SupabaseClientProvider.getInstance();

  async getAgent(tenantId: number): Promise<E.Either<Error, InboxAgent | null>> {
    const { data, error } = await this.client
      .from('inbox_agents')
      .select('*')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) return E.left(new Error(error.message));
    return E.right(data ? toAgent(data) : null);
  }

  async saveAgent(tenantId: number, patch: Partial<InboxAgent>): Promise<E.Either<Error, InboxAgent>> {
    const { data, error } = await this.client
      .from('inbox_agents')
      .upsert({ tenant_id: tenantId, ...fromAgent(patch), updated_at: new Date().toISOString() }, { onConflict: 'tenant_id' })
      .select('*')
      .single();
    if (error) return E.left(new Error(error.message));
    return E.right(toAgent(data));
  }

  // ── Biblioteca ──────────────────────────────────────────────────────────
  async listKnowledge(tenantId: number): Promise<E.Either<Error, AgentKnowledge[]>> {
    const { data, error } = await this.client
      .from('inbox_agent_knowledge')
      .select('id, kind, title, content')
      .eq('tenant_id', tenantId)
      .order('created_at');
    if (error) return E.left(new Error(error.message));
    return E.right((data ?? []) as AgentKnowledge[]);
  }

  async saveKnowledge(
    tenantId: number,
    item: { id: number | null; kind: KnowledgeKind; title: string; content: string }
  ): Promise<E.Either<Error, AgentKnowledge>> {
    const row = { tenant_id: tenantId, kind: item.kind, title: item.title, content: item.content, updated_at: new Date().toISOString() };
    const q = item.id
      ? this.client.from('inbox_agent_knowledge').update(row).eq('id', item.id)
      : this.client.from('inbox_agent_knowledge').insert(row);
    const { data, error } = await q.select('id, kind, title, content').single();
    if (error) return E.left(new Error(error.message));
    return E.right(data as AgentKnowledge);
  }

  async deleteKnowledge(id: number): Promise<E.Either<Error, void>> {
    const { error } = await this.client.from('inbox_agent_knowledge').delete().eq('id', id);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  // ── Atención humana ─────────────────────────────────────────────────────
  /** Escenarios de la tienda. La primera vez siembra los de fábrica. */
  async listHandoffs(tenantId: number): Promise<E.Either<Error, AgentHandoff[]>> {
    const { data, error } = await this.client
      .from('inbox_agent_handoffs')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('position');
    if (error) return E.left(new Error(error.message));
    const rows = data ?? [];
    const missing = BUILTIN_HANDOFFS.filter((b) => !rows.some((r) => r['builtin'] === b.builtin));
    if (!missing.length) return E.right(rows.map(toHandoff));
    const { data: seeded, error: seedError } = await this.client
      .from('inbox_agent_handoffs')
      .upsert(
        missing.map((b) => ({
          tenant_id: tenantId,
          builtin: b.builtin,
          name: b.name,
          description: b.description,
          ask_before: b.askBefore,
          question: b.question,
          enabled: b.enabled,
          position: b.position,
        })),
        { onConflict: 'tenant_id,builtin', ignoreDuplicates: true }
      )
      .select('*');
    if (seedError) return E.left(new Error(seedError.message));
    return E.right([...rows, ...(seeded ?? [])].map(toHandoff).sort((a, b) => a.position - b.position));
  }

  async saveHandoff(tenantId: number, h: AgentHandoff): Promise<E.Either<Error, AgentHandoff>> {
    const row = {
      tenant_id: tenantId,
      builtin: h.builtin,
      name: h.name,
      description: h.description,
      ask_before: h.askBefore,
      question: h.askBefore ? h.question : '',
      assign_to_user_id: h.assignToUserId,
      enabled: h.enabled,
      position: h.position,
      updated_at: new Date().toISOString(),
    };
    const q = h.id
      ? this.client.from('inbox_agent_handoffs').update(row).eq('id', h.id)
      : this.client.from('inbox_agent_handoffs').insert(row);
    const { data, error } = await q.select('*').single();
    if (error) return E.left(new Error(error.message));
    return E.right(toHandoff(data));
  }

  async deleteHandoff(id: number): Promise<E.Either<Error, void>> {
    const { error } = await this.client.from('inbox_agent_handoffs').delete().eq('id', id).is('builtin', null);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  // ── Probar ──────────────────────────────────────────────────────────────
  /** Chat de prueba: el agente real en modo simulación (no envía nada). */
  async simulate(
    tenantId: number,
    messages: AgentTestMessage[],
    phone?: string
  ): Promise<E.Either<Error, { reply: string; extras: string[]; handoff: string | null; logId: number | null }>> {
    const { data, error } = await this.client.functions.invoke('inbox-agent', {
      body: {
        action: 'simulate',
        tenantId,
        messages: messages.map((m) => ({ role: m.role, text: m.text })),
        ...(phone ? { phone } : {}),
      },
    });
    if (error || !data || data.error) {
      let msg = data?.error ?? error?.message ?? 'No se pudo probar el agente';
      try {
        const body = await (error as any)?.context?.json?.();
        if (body?.error) msg = body.error;
      } catch {
        /* sin cuerpo */
      }
      return E.left(new Error(msg));
    }
    return E.right({
      reply: data.reply ?? '',
      extras: (data.sent ?? []).map((s: { text: string }) => s.text),
      handoff: data.handoff?.name ?? data.handoff?.reason ?? null,
      logId: data.logId ?? null,
    });
  }

  async feedback(logId: number, value: -1 | 1 | null): Promise<E.Either<Error, void>> {
    const { error } = await this.client.from('inbox_agent_log').update({ feedback: value }).eq('id', logId);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  // ── Por conversación ────────────────────────────────────────────────────
  async setChatAgent(chatId: number, enabled: boolean): Promise<E.Either<Error, void>> {
    const { error } = await this.client.from('chats').update({ agent_enabled: enabled }).eq('id', chatId);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  /** "Estoy escribiendo": el agente espera mientras dure (0 = libera). */
  async hold(chatId: number, seconds: number): Promise<E.Either<Error, void>> {
    const { error } = await this.client.rpc('inbox_agent_hold', { p_chat_id: chatId, p_seconds: seconds });
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }
}
