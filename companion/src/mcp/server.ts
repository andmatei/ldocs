import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { checkIdentityMode } from '../core/policy.js';
import type { AgentMode, OpenDocRecord, ProposalKind } from '../core/types.js';

export interface McpBridgeClient {
  listOpenDocs(): Promise<OpenDocRecord[]>;
  getOutline(docId: string): Promise<{
    documentId: string;
    title: string;
    revisionId: string;
    sections: Array<{
      sectionId: string;
      tabId: string;
      tabTitle: string;
      heading: string;
      level: string;
      charCount: number;
    }>;
    openCommentCount: number;
  }>;
  readSection(
    docId: string,
    sectionId: string,
  ): Promise<{ sectionId: string; heading: string; text: string }>;
  searchDoc(
    docId: string,
    query: string,
  ): Promise<Array<{ pid: string; tabId: string; sectionId: string; snippet: string }>>;
  stageProposal(
    docId: string,
    input: {
      agentId: string;
      handle: string;
      mode: AgentMode;
      kind: ProposalKind;
      quote: string;
      contextBefore?: string | undefined;
      contextAfter?: string | undefined;
      body: string;
      replace?: string | undefined;
    },
  ): Promise<{ id: string; status: string }>;
}

export interface DocsMcpOptions {
  agentId?: string;
  agentHandle: string;
  mode: AgentMode;
}

export interface ToolResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

const TOOL_DEFINITIONS = [
  {
    name: 'doc_list_open',
    description: 'List Google Docs currently open and paired in the ldocs Companion side panel.',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'doc_get_outline',
    description: 'Get the Tab and Heading section outline of a paired Google Doc.',
    inputSchema: {
      type: 'object' as const,
      properties: { docId: { type: 'string', description: 'Google Doc ID' } },
      required: ['docId'],
    },
  },
  {
    name: 'doc_read_section',
    description: 'Read one compact heading section from a Google Doc without raw Docs JSON.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        docId: { type: 'string' },
        sectionId: { type: 'string', description: 'Section ID from doc_get_outline (e.g. s1)' },
      },
      required: ['docId', 'sectionId'],
    },
  },
  {
    name: 'doc_search',
    description:
      'Search a Google Doc by case-insensitive substring and return matching paragraph IDs and snippets.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        docId: { type: 'string' },
        query: { type: 'string' },
      },
      required: ['docId', 'query'],
    },
  },
  {
    name: 'doc_stage_proposal',
    description:
      'Stage a private comment or tracked suggestion in the ldocs Companion side panel for human review.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        docId: { type: 'string' },
        kind: { type: 'string', enum: ['comment', 'suggestion'] },
        quote: { type: 'string', description: 'Exact verbatim quote from one paragraph' },
        contextBefore: { type: 'string' },
        contextAfter: { type: 'string' },
        body: { type: 'string', description: 'Comment text or rationale' },
        replace: {
          type: 'string',
          description: 'Replacement text (required when kind is suggestion)',
        },
      },
      required: ['docId', 'kind', 'quote', 'body'],
    },
  },
];

export function buildDocsMcpServer(client: McpBridgeClient, opts: DocsMcpOptions) {
  const server = new Server(
    { name: 'ldocs-companion-mcp', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  const callTool = async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<ToolResult> => {
    try {
      switch (name) {
        case 'doc_list_open': {
          const docs = await client.listOpenDocs();
          return { content: [{ type: 'text', text: JSON.stringify(docs, null, 2) }] };
        }
        case 'doc_get_outline': {
          const outline = await client.getOutline(String(args['docId'] ?? ''));
          return { content: [{ type: 'text', text: JSON.stringify(outline, null, 2) }] };
        }
        case 'doc_read_section': {
          const sec = await client.readSection(
            String(args['docId'] ?? ''),
            String(args['sectionId'] ?? ''),
          );
          return { content: [{ type: 'text', text: JSON.stringify(sec, null, 2) }] };
        }
        case 'doc_search': {
          const hits = await client.searchDoc(
            String(args['docId'] ?? ''),
            String(args['query'] ?? ''),
          );
          return { content: [{ type: 'text', text: JSON.stringify(hits, null, 2) }] };
        }
        case 'doc_stage_proposal': {
          const kind = args['kind'] === 'suggestion' ? 'suggestion' : 'comment';
          const check = checkIdentityMode(opts.mode, kind);
          if (!check.allowed) {
            return { isError: true, content: [{ type: 'text', text: check.reason }] };
          }
          const staged = await client.stageProposal(String(args['docId'] ?? ''), {
            agentId: opts.agentId ?? opts.agentHandle,
            handle: opts.agentHandle,
            mode: opts.mode,
            kind,
            quote: String(args['quote'] ?? ''),
            contextBefore:
              typeof args['contextBefore'] === 'string' ? args['contextBefore'] : undefined,
            contextAfter:
              typeof args['contextAfter'] === 'string' ? args['contextAfter'] : undefined,
            body: String(args['body'] ?? ''),
            replace: typeof args['replace'] === 'string' ? args['replace'] : undefined,
          });
          return { content: [{ type: 'text', text: JSON.stringify(staged, null, 2) }] };
        }
        default:
          return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
      }
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
      };
    }
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_DEFINITIONS }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const res = await callTool(
      req.params.name,
      (req.params.arguments ?? {}) as Record<string, unknown>,
    );
    return res;
  });

  return {
    server,
    toolNames: TOOL_DEFINITIONS.map((t) => t.name),
    callTool,
  };
}
