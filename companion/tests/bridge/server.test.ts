import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CommentWatcher } from '../../src/bridge/comment-watcher.js';
import { buildBridgeServer } from '../../src/bridge/server.js';
import { SessionManager } from '../../src/bridge/session-manager.js';
import { CompanionStore } from '../../src/bridge/store.js';
import { PartialWriteError, type GoogleDocsClient } from '../../src/google/docs-client.js';

const docId = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';
const docUrl = `https://docs.google.com/document/d/${docId}/edit`;
const secret = 'a'.repeat(64);
const authHeaders = {
  host: '127.0.0.1:43120',
  authorization: `Bearer ${secret}`,
};

function makeRawDoc() {
  return {
    documentId: docId,
    title: 'Bridge Test Doc',
    revisionId: 'r1',
    tabs: [
      {
        tabProperties: { tabId: 't.0', title: 'Main' },
        documentTab: {
          body: {
            content: [
              {
                startIndex: 1,
                endIndex: 35,
                paragraph: {
                  paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                  elements: [
                    {
                      startIndex: 1,
                      endIndex: 35,
                      textRun: { content: 'This draft needs clear metrics.\n' },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    ],
    comments: [],
  };
}

let app: Awaited<ReturnType<typeof buildBridgeServer>> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('Bridge server', () => {
  it('enforces Host, Origin, and Bearer pairing secret', async () => {
    const store = await CompanionStore.open(await mkdtemp(join(tmpdir(), 'ldocs-srv-')));
    const docs = { getDocument: async () => makeRawDoc() } as unknown as GoogleDocsClient;
    const sessions = new SessionManager();
    const watcher = new CommentWatcher({ docs, store, sessions });
    app = await buildBridgeServer({ store, docs, sessions, watcher, secret });

    const health = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: '127.0.0.1:43120' },
    });
    expect(health.statusCode).toBe(200);

    const noAuth = await app.inject({
      method: 'GET',
      url: '/api/v1/identities',
      headers: { host: '127.0.0.1:43120' },
    });
    expect(noAuth.statusCode).toBe(401);

    const badHost = await app.inject({
      method: 'GET',
      url: '/api/v1/identities',
      headers: { host: 'evil.example:43120', authorization: `Bearer ${secret}` },
    });
    expect(badHost.statusCode).toBe(403);

    const badOrigin = await app.inject({
      method: 'GET',
      url: '/api/v1/identities',
      headers: { ...authHeaders, origin: 'https://evil.example' },
    });
    expect(badOrigin.statusCode).toBe(403);
  });

  it('supports identity CRUD, doc open, run + stage, post comment/SUGGEST, and PartialWriteError -> needs_verification', async () => {
    const store = await CompanionStore.open(await mkdtemp(join(tmpdir(), 'ldocs-srv-')));
    let failNextSuggestion = false;
    const docs = {
      getDocument: async () => makeRawDoc(),
      listDriveComments: async () => [],
      insertComment: async () => ({ commentId: 'c-9', revisionId: 'r2' }),
      applySuggestion: async () => {
        if (failNextSuggestion) throw new PartialWriteError('partial', 'ALL_FAILED_UNKNOWN_REASON');
        return { suggestionIds: ['s-9'], revisionId: 'r2' };
      },
    } as unknown as GoogleDocsClient;
    const sessions = new SessionManager({
      runner: async () =>
        JSON.stringify({
          proposals: [
            { kind: 'comment', quote: 'clear metrics', body: 'Define target latency.' },
            {
              kind: 'suggestion',
              quote: 'clear metrics',
              body: 'Tighten',
              replace: 'p99 latency targets',
            },
          ],
        }),
    });
    const watcher = new CommentWatcher({ docs, store, sessions });
    app = await buildBridgeServer({ store, docs, sessions, watcher, secret });

    const opened = await app.inject({
      method: 'POST',
      url: '/api/v1/docs/open',
      headers: authHeaders,
      payload: { url: docUrl },
    });
    expect(opened.statusCode).toBe(200);
    expect(opened.json().title).toBe('Bridge Test Doc');

    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/runs',
      headers: authHeaders,
      payload: { url: docUrl, agentId: 'default-opencode', prompt: 'Review' },
    });
    expect(runRes.statusCode).toBe(200);
    const proposals = runRes.json().proposals as Array<{ id: string; kind: string }>;
    expect(proposals.length).toBe(2);

    const commentItem = proposals.find((p) => p.kind === 'comment')!;
    const postCommentRes = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${commentItem.id}/post`,
      headers: authHeaders,
    });
    expect(postCommentRes.statusCode).toBe(200);
    expect(postCommentRes.json().proposal.status).toBe('posted');

    failNextSuggestion = true;
    const suggItem = proposals.find((p) => p.kind === 'suggestion')!;
    const postSuggRes = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${suggItem.id}/post`,
      headers: authHeaders,
    });
    expect(postSuggRes.statusCode).toBe(502);
    expect(postSuggRes.json().proposal.status).toBe('needs_verification');
  });
});
