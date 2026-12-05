import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { TenantStore } from '@catalogohoy/tenant';
import {
  AgentHandoff,
  AgentKnowledge,
  DEFAULT_AGENT,
  InboxAgent,
  KnowledgeKind,
} from '../domain/inbox-agent';
import { InboxAgentService } from './inbox-agent.service';

interface InboxAgentState {
  agent: InboxAgent | null;
  knowledge: AgentKnowledge[];
  handoffs: AgentHandoff[];
  isLoading: boolean;
  loaded: boolean;
  isSaving: boolean;
}

const initialState: InboxAgentState = {
  agent: null,
  knowledge: [],
  handoffs: [],
  isLoading: false,
  loaded: false,
  isSaving: false,
};

export const InboxAgentStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    /** Onboarding terminado y agente encendido en algún canal. */
    isActive: computed(() => !!store.agent()?.enabled && !!store.agent()?.onboardedAt),
    onboarded: computed(() => !!store.agent()?.onboardedAt),
  })),
  withMethods((store, service = inject(InboxAgentService), tenantStore = inject(TenantStore)) => ({
    async load(force = false): Promise<void> {
      if (store.loaded() && !force) return;
      const tenantId = await tenantStore.getTenantIdAsync();
      if (!tenantId) return;
      patchState(store, { isLoading: true });
      const [agent, knowledge, handoffs] = await Promise.all([
        service.getAgent(tenantId),
        service.listKnowledge(tenantId),
        service.listHandoffs(tenantId),
      ]);
      patchState(store, {
        agent: agent.isRight() ? agent.value ?? { tenantId, ...DEFAULT_AGENT } : { tenantId, ...DEFAULT_AGENT },
        knowledge: knowledge.isRight() ? knowledge.value : [],
        handoffs: handoffs.isRight() ? handoffs.value : [],
        isLoading: false,
        loaded: true,
      });
    },

    async saveAgent(patch: Partial<InboxAgent>): Promise<boolean> {
      const tenantId = await tenantStore.getTenantIdAsync();
      if (!tenantId) return false;
      patchState(store, { isSaving: true });
      const result = await service.saveAgent(tenantId, patch);
      patchState(store, { isSaving: false });
      if (result.isLeft()) return false;
      patchState(store, { agent: result.value });
      return true;
    },

    async saveKnowledge(item: { id: number | null; kind: KnowledgeKind; title: string; content: string }): Promise<boolean> {
      const tenantId = await tenantStore.getTenantIdAsync();
      if (!tenantId) return false;
      const result = await service.saveKnowledge(tenantId, item);
      if (result.isLeft()) return false;
      const saved = result.value;
      patchState(store, {
        knowledge: item.id
          ? store.knowledge().map((k) => (k.id === saved.id ? saved : k))
          : [...store.knowledge(), saved],
      });
      return true;
    },

    async deleteKnowledge(id: number): Promise<void> {
      const result = await service.deleteKnowledge(id);
      if (result.isRight()) patchState(store, { knowledge: store.knowledge().filter((k) => k.id !== id) });
    },

    async saveHandoff(h: AgentHandoff): Promise<boolean> {
      const tenantId = await tenantStore.getTenantIdAsync();
      if (!tenantId) return false;
      const position = h.id ? h.position : Math.max(0, ...store.handoffs().map((x) => x.position)) + 1;
      const result = await service.saveHandoff(tenantId, { ...h, position });
      if (result.isLeft()) return false;
      const saved = result.value;
      patchState(store, {
        handoffs: h.id
          ? store.handoffs().map((x) => (x.id === saved.id ? saved : x))
          : [...store.handoffs(), saved],
      });
      return true;
    },

    async deleteHandoff(id: number): Promise<void> {
      const result = await service.deleteHandoff(id);
      if (result.isRight()) patchState(store, { handoffs: store.handoffs().filter((h) => h.id !== id) });
    },
  }))
);
