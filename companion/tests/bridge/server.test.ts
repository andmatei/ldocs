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

    // C4: PATCH on posted or needs_verification proposals must be rejected with 409.
    const patchPosted = await app.inject({
      method: 'PATCH',
      url: `/api/v1/docs/${docId}/proposals/${commentItem.id}`,
      headers: authHeaders,
      payload: { body: 'mutated after post' },
    });
    expect(patchPosted.statusCode).toBe(409);

    const patchVerify = await app.inject({
      method: 'PATCH',
      url: `/api/v1/docs/${docId}/proposals/${suggItem.id}`,
      headers: authHeaders,
      payload: { body: 'mutated during verify' },
    });
    expect(patchVerify.statusCode).toBe(409);
  });

  it('I1, I2, I6: downgrades opaque SUGGEST to comment, trims untrimmed quote on post, resolves MCP handle, and preserves open-docs URL', async () => {
    const store = await CompanionStore.open(await mkdtemp(join(tmpdir(), 'ldocs-srv-')));
    await store.upsertIdentity({
      handle: 'revbot',
      displayName: 'Reviewer',
      harness: 'opencode',
      mode: 'reviewer',
      tags: [],
      commentPrefix: true,
    });

    const postedComments: string[] = [];
    const postedOldTexts: string[] = [];
    const chipDoc = {
      documentId: docId,
      title: 'Chip Doc',
      revisionId: 'r1',
      tabs: [
        {
          tabProperties: { tabId: 't.0', title: 'Main' },
          documentTab: {
            body: {
              content: [
                {
                  startIndex: 1,
                  endIndex: 25,
                  paragraph: {
                    paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                    elements: [
                      { startIndex: 1, endIndex: 7, textRun: { content: 'Owner ' } },
                      { startIndex: 7, endIndex: 8, person: { personProperties: { name: 'Ada' } } },
                      { startIndex: 8, endIndex: 24, textRun: { content: ' checks metrics\n' } },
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

    const docs = {
      getDocument: async () => chipDoc,
      insertComment: async (_id: string, input: { content: string }) => {
        postedComments.push(input.content);
        return { commentId: 'c-1', revisionId: 'r2' };
      },
      applySuggestion: async (_id: string, input: { oldText: string }) => {
        postedOldTexts.push(input.oldText);
        return { suggestionIds: ['s-1'], revisionId: 'r2' };
      },
    } as unknown as GoogleDocsClient;
    const sessions = new SessionManager();
    const watcher = new CommentWatcher({ docs, store, sessions });
    app = await buildBridgeServer({ store, docs, sessions, watcher, secret });

    await app.inject({
      method: 'POST',
      url: '/api/v1/docs/open',
      headers: authHeaders,
      payload: { url: docUrl },
    });

    // I6: GET outline must NOT overwrite full URL in open-docs.json.
    const outlineRes = await app.inject({
      method: 'GET',
      url: `/api/v1/docs/${docId}/outline`,
      headers: authHeaders,
    });
    expect(outlineRes.statusCode).toBe(200);
    expect((await store.listOpenDocs())[0]?.url).toBe(docUrl);

    // I6: staging via handle 'revbot' (even without mode or with mode='suggestion') enforces stored reviewer mode.
    const blockedRev = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals`,
      headers: authHeaders,
      payload: {
        agentId: 'revbot',
        handle: 'revbot',
        mode: 'suggestion',
        kind: 'suggestion',
        quote: 'checks metrics',
        body: 'tighten',
        replace: 'tracks metrics',
      },
    });
    expect(blockedRev.statusCode).toBe(403);

    // I6: comment staged by handle 'revbot' applies commentPrefix on post.
    const revComment = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals`,
      headers: authHeaders,
      payload: {
        agentId: 'revbot',
        handle: 'revbot',
        kind: 'comment',
        quote: 'checks metrics',
        body: 'Add SLO.',
      },
    });
    expect(revComment.statusCode).toBe(201);
    const revPropId = revComment.json().proposal.id as string;
    await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${revPropId}/post`,
      headers: authHeaders,
    });
    expect(postedComments[0]).toBe('[revbot] Add SLO.');

    // I1: suggestion overlapping smart chip fails 409, downgrades via PATCH kind='comment', then posts cleanly.
    const chipSugg = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals`,
      headers: authHeaders,
      payload: {
        agentId: 'opencode',
        handle: 'opencode',
        kind: 'suggestion',
        quote: 'Owner @Ada checks',
        body: 'Clarify owner',
        replace: 'Owner @Ada verifies',
      },
    });
    const chipId = chipSugg.json().proposal.id as string;
    const chipPost = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${chipId}/post`,
      headers: authHeaders,
    });
    expect(chipPost.statusCode).toBe(409);
    expect(chipPost.json().proposal.overlapsOpaque).toBe(true);

    const downgrade = await app.inject({
      method: 'PATCH',
      url: `/api/v1/docs/${docId}/proposals/${chipId}`,
      headers: authHeaders,
      payload: { kind: 'comment' },
    });
    expect(downgrade.statusCode).toBe(200);
    expect(downgrade.json().proposal.kind).toBe('comment');

    const chipAsComment = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${chipId}/post`,
      headers: authHeaders,
    });
    expect(chipAsComment.statusCode).toBe(200);

    // I2: untrimmed quote passes trimmed matchedText as oldText to applySuggestion.
    const spaced = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals`,
      headers: authHeaders,
      payload: {
        agentId: 'opencode',
        handle: 'opencode',
        kind: 'suggestion',
        quote: '  checks metrics  ',
        body: 'Tighten',
        replace: 'tracks metrics',
      },
    });
    const spacedId = spaced.json().proposal.id as string;
    const spacedPost = await app.inject({
      method: 'POST',
      url: `/api/v1/docs/${docId}/proposals/${spacedId}/post`,
      headers: authHeaders,
    });
    expect(spacedPost.statusCode).toBe(200);
    expect(postedOldTexts[0]).toBe('checks metrics');
  });
});
