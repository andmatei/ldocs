import { describe, expect, it } from 'vitest';
import { buildDocsMcpServer, type McpBridgeClient } from '../../src/mcp/server.js';

function makeFakeClient(): { client: McpBridgeClient; staged: unknown[] } {
  const staged: unknown[] = [];
  const client: McpBridgeClient = {
    listOpenDocs: async () => [
      {
        documentId: 'doc1',
        url: 'https://docs.google.com/document/d/doc1/edit',
        title: 'T',
        revisionId: 'r1',
        updatedAt: '2026-12-24',
      },
    ],
    getOutline: async () => ({
      documentId: 'doc1',
      title: 'T',
      revisionId: 'r1',
      sections: [
        {
          sectionId: 's1',
          tabId: 't.0',
          tabTitle: 'Main',
          heading: 'Intro',
          level: 'HEADING_1',
          charCount: 40,
        },
      ],
      openCommentCount: 0,
    }),
    readSection: async () => ({ sectionId: 's1', heading: 'Intro', text: 'Body text' }),
    searchDoc: async () => [{ pid: 'p1', tabId: 't.0', sectionId: 's1', snippet: 'Body text' }],
    stageProposal: async (docId, input) => {
      if (input.mode === 'reviewer' && input.kind === 'suggestion') {
        throw new Error('Identity is in reviewer mode');
      }
      staged.push({ docId, ...input });
      return { id: 'prop-1', status: 'staged' };
    },
  };
  return { client, staged };
}

describe('Docs MCP server', () => {
  it('registers all 5 Docs tools and routes calls through the bridge client', async () => {
    const { client, staged } = makeFakeClient();
    const mcp = buildDocsMcpServer(client, { agentHandle: 'opencode', mode: 'suggestion' });
    expect(mcp.toolNames.sort()).toEqual([
      'doc_get_outline',
      'doc_list_open',
      'doc_read_section',
      'doc_search',
      'doc_stage_proposal',
    ]);

    const res = await mcp.callTool('doc_stage_proposal', {
      docId: 'doc1',
      kind: 'comment',
      quote: 'Body text',
      body: 'Clarify this',
    });
    expect(res.isError).not.toBe(true);
    expect(staged.length).toBe(1);
  });

  it('refuses suggestion proposals when attached as a reviewer identity', async () => {
    const { client } = makeFakeClient();
    const mcp = buildDocsMcpServer(client, { agentHandle: 'rev', mode: 'reviewer' });
    const res = await mcp.callTool('doc_stage_proposal', {
      docId: 'doc1',
      kind: 'suggestion',
      quote: 'Body text',
      body: 'Tighten',
      replace: 'Crisp text',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0]?.text).toContain('reviewer mode');
  });
});
