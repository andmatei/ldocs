import type { AgentIdentity, SessionSummary, StagedProposal } from '../core/types.js';

export interface OpenedDocInfo {
  documentId: string;
  title: string;
  revisionId: string;
  paragraphCount: number;
  openCommentCount: number;
  watcherEnabled: boolean;
  sections: Array<{
    sectionId: string;
    tabId: string;
    tabTitle: string;
    heading: string;
    level: string;
    charCount: number;
  }>;
}

export type SaveIdentityPayload = Omit<AgentIdentity, 'id' | 'kind'> & { id?: string | undefined };

export interface BridgeApi {
  openDoc(url: string): Promise<OpenedDocInfo>;
  listIdentities(): Promise<AgentIdentity[]>;
  saveIdentity(payload: SaveIdentityPayload): Promise<AgentIdentity>;
  deleteIdentity(id: string): Promise<void>;
  listSessions(docId?: string): Promise<SessionSummary[]>;
  createSession(url: string, agentId: string, pinnedContext?: string): Promise<SessionSummary>;
  stopSession(docId: string, agentId: string): Promise<void>;
  runAgent(
    url: string,
    agentId: string,
    prompt: string,
    pinnedContext?: string,
  ): Promise<{
    documentId: string;
    revisionId: string;
    session: SessionSummary;
    proposals: StagedProposal[];
  }>;
  listProposals(docId: string): Promise<StagedProposal[]>;
  updateProposal(
    docId: string,
    id: string,
    patch: { kind?: 'comment' | 'suggestion'; quote?: string; body?: string; replace?: string },
  ): Promise<StagedProposal>;
  deleteProposal(docId: string, id: string): Promise<void>;
  postProposal(docId: string, id: string): Promise<StagedProposal>;
  setWatcher(docId: string, enabled: boolean): Promise<{ enabled: boolean }>;
  subscribe(onEvent: (event: { type: string; data: unknown }) => void): () => void;
}

export function createBridgeApi(config: {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}): BridgeApi {
  const base = config.baseUrl.replace(/\/$/, '');
  const fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);

  const req = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.token}`,
    };
    if (init.body) headers['Content-Type'] = 'application/json';

    const res = await fetchFn(`${base}${path}`, { ...init, headers });
    const text = await res.text();
    let json: Record<string, unknown>;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = { error: text };
    }
    if (!res.ok) {
      const msg = String(
        (res.status >= 500
          ? (json['message'] ?? json['error'])
          : (json['error'] ?? json['message'])) ?? `Bridge HTTP ${res.status}`,
      );
      throw new Error(res.status === 401 ? `Pairing failed: ${msg}` : msg);
    }
    return json as T;
  };

  return {
    openDoc: (url) => req('/api/v1/docs/open', { method: 'POST', body: JSON.stringify({ url }) }),
    listIdentities: async () =>
      (await req<{ identities: AgentIdentity[] }>('/api/v1/identities')).identities,
    saveIdentity: async (payload) =>
      (
        await req<{ identity: AgentIdentity }>('/api/v1/identities', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      ).identity,
    deleteIdentity: async (id) => {
      await req(`/api/v1/identities/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    listSessions: async (docId) => {
      const q = docId ? `?docId=${encodeURIComponent(docId)}` : '';
      return (await req<{ sessions: SessionSummary[] }>(`/api/v1/sessions${q}`)).sessions;
    },
    createSession: async (url, agentId, pinnedContext) =>
      (
        await req<{ session: SessionSummary }>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({ url, agentId, pinnedContext }),
        })
      ).session,
    stopSession: async (docId, agentId) => {
      await req(`/api/v1/sessions/${encodeURIComponent(docId)}/${encodeURIComponent(agentId)}`, {
        method: 'DELETE',
      });
    },
    runAgent: (url, agentId, prompt, pinnedContext) =>
      req('/api/v1/runs', {
        method: 'POST',
        body: JSON.stringify({ url, agentId, prompt, pinnedContext }),
      }),
    listProposals: async (docId) =>
      (
        await req<{ proposals: StagedProposal[] }>(
          `/api/v1/docs/${encodeURIComponent(docId)}/proposals`,
        )
      ).proposals,
    updateProposal: async (docId, id, patch) =>
      (
        await req<{ proposal: StagedProposal }>(
          `/api/v1/docs/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(id)}`,
          { method: 'PATCH', body: JSON.stringify(patch) },
        )
      ).proposal,
    deleteProposal: async (docId, id) => {
      await req(`/api/v1/docs/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    postProposal: async (docId, id) =>
      (
        await req<{ proposal: StagedProposal }>(
          `/api/v1/docs/${encodeURIComponent(docId)}/proposals/${encodeURIComponent(id)}/post`,
          { method: 'POST' },
        )
      ).proposal,
    setWatcher: (docId, enabled) =>
      req(`/api/v1/docs/${encodeURIComponent(docId)}/watcher`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    subscribe: (onEvent) => {
      const controller = new AbortController();
      void (async () => {
        try {
          const res = await fetchFn(`${base}/api/v1/events`, {
            headers: { Authorization: `Bearer ${config.token}` },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) return;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              let type = 'message';
              let dataStr = '';
              for (const line of block.split('\n')) {
                if (line.startsWith('event:')) type = line.slice(6).trim();
                else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
              }
              if (dataStr) {
                try {
                  onEvent({ type, data: JSON.parse(dataStr) as unknown });
                } catch {
                  // Ignore malformed SSE frames.
                }
              }
            }
          }
        } catch {
          // Aborted or bridge offline.
        }
      })();
      return () => controller.abort();
    },
  };
}
