import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CompanionStore, defaultDataDir } from '../bridge/store.js';
import type { AgentMode } from '../core/types.js';
import { buildDocsMcpServer, type McpBridgeClient } from './server.js';

function createHttpBridgeClient(baseUrl: string, secret: string): McpBridgeClient {
  const req = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(json['error'] ?? `Bridge HTTP ${res.status}`));
    return json as T;
  };

  return {
    listOpenDocs: async () =>
      (
        await req<{ docs: Awaited<ReturnType<McpBridgeClient['listOpenDocs']>> }>(
          '/api/v1/docs/open',
        )
      ).docs,
    getOutline: async (docId) => req(`/api/v1/docs/${encodeURIComponent(docId)}/outline`),
    readSection: async (docId, sectionId) =>
      req(`/api/v1/docs/${encodeURIComponent(docId)}/sections/${encodeURIComponent(sectionId)}`),
    searchDoc: async (docId, query) =>
      (
        await req<{ hits: Awaited<ReturnType<McpBridgeClient['searchDoc']>> }>(
          `/api/v1/docs/${encodeURIComponent(docId)}/search?q=${encodeURIComponent(query)}`,
        )
      ).hits,
    stageProposal: async (docId, input) => {
      const out = await req<{ proposal: { id: string; status: string } }>(
        `/api/v1/docs/${encodeURIComponent(docId)}/proposals`,
        { method: 'POST', body: JSON.stringify(input) },
      );
      return out.proposal;
    },
  };
}

async function main() {
  const store = await CompanionStore.open(defaultDataDir());
  const install = await store.readInstall();
  if (!install) {
    process.stderr.write(
      'ldocs-companion bridge has not been started yet (install.json missing). Run `pnpm --filter ldocs-companion start` first.\n',
    );
    process.exit(1);
  }

  const handle = process.env['LDOCS_COMPANION_AGENT'] ?? 'opencode';
  const stored = await store.findIdentityByIdOrHandle(handle);
  const modeEnv = process.env['LDOCS_COMPANION_MODE'];
  const mode: AgentMode =
    modeEnv === 'reviewer' || modeEnv === 'suggestion' ? modeEnv : (stored?.mode ?? 'reviewer');
  const baseUrl = `http://127.0.0.1:${install.port}`;

  const { server } = buildDocsMcpServer(createHttpBridgeClient(baseUrl, install.secret), {
    agentId: stored?.id ?? handle,
    agentHandle: stored?.handle ?? handle,
    mode,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`ldocs-companion-mcp connected to ${baseUrl} as @${handle} (${mode})\n`);
}

void main();
