import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CommentWatcher } from '../../src/bridge/comment-watcher.js';
import { SessionManager } from '../../src/bridge/session-manager.js';
import { CompanionStore } from '../../src/bridge/store.js';
import type { DriveCommentSummary, GoogleDocsClient } from '../../src/google/docs-client.js';

const docId = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';

function makeFakeRawDoc(commentId: string, text: string) {
  return {
    documentId: docId,
    title: 'Watched Doc',
    revisionId: 'r1',
    tabs: [
      {
        tabProperties: { tabId: 't.0', title: 'Main' },
        documentTab: {
          body: {
            content: [
              {
                startIndex: 1,
                endIndex: 30,
                paragraph: {
                  paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                  elements: [
                    {
                      startIndex: 1,
                      endIndex: 30,
                      textRun: { content: 'This sentence is wordy here.\n' },
                    },
                  ],
                },
              },
            ],
          },
          commentAnchors: { a1: { ranges: [{ startIndex: 1, endIndex: 28 }] } },
        },
      },
    ],
    comments: [
      {
        commentId,
        status: 'OPEN',
        plainTextQuote: 'This sentence is wordy here.',
        anchorId: 'a1',
        headPost: { postId: 'post-1', content: text, author: { displayName: 'Ada', me: true } },
        replies: [],
      },
    ],
  };
}

describe('CommentWatcher', () => {
  it('skips full getDocument when no Drive comment mentions a registered @handle', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-watch-'));
    const store = await CompanionStore.open(dir);
    let getDocCalls = 0;

    const fakeDocs = {
      listDriveComments: async (): Promise<DriveCommentSummary[]> => [
        {
          id: 'c1',
          resolved: false,
          content: 'Regular human comment without mentions',
          replies: [],
        },
      ],
      getDocument: async () => {
        getDocCalls += 1;
        return makeFakeRawDoc('c1', 'no mention');
      },
    } as unknown as GoogleDocsClient;

    const watcher = new CommentWatcher({ docs: fakeDocs, store, sessions: new SessionManager() });
    const count = await watcher.pollDocOnce(docId);
    expect(count).toBe(0);
    expect(getDocCalls).toBe(0);
  });

  it('posts a 👀 reply, updates it in place, and never changes the Doc in any mode', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-watch-'));
    const store = await CompanionStore.open(dir);
    await store.upsertIdentity({
      handle: 'revbot',
      displayName: 'Reviewer',
      harness: 'opencode',
      mode: 'reviewer',
      tags: [],
    });

    const events: string[] = [];
    const driveComments: DriveCommentSummary[] = [
      {
        id: 'c1',
        resolved: false,
        author: { me: true },
        content: '@opencode tighten this',
        replies: [],
      },
    ];
    let currentDoc = makeFakeRawDoc('c1', '@opencode tighten this');

    const fakeDocs = {
      listDriveComments: async () => driveComments,
      getDocument: async () => currentDoc,
      addCommentReply: async (_id: string, input: { commentId: string; content?: string }) => {
        events.push(`reply:${input.content}`);
        return { postId: 'ack-99' };
      },
      applySuggestion: async () => {
        events.push('suggest');
        return { suggestionIds: ['s-1'], revisionId: 'r2' };
      },
      updateCommentPost: async (_id: string, input: { postId: string; content: string }) => {
        events.push(`update:${input.postId}:${input.content}`);
      },
    } as unknown as GoogleDocsClient;

    const sessions = new SessionManager({
      runner: async () =>
        JSON.stringify({ reply: 'Tightened.', suggestion: { replace: 'This sentence is clear.' } }),
    });

    const watcher = new CommentWatcher({ docs: fakeDocs, store, sessions });
    expect(await watcher.pollDocOnce(docId)).toBe(1);
    expect(events[0]).toBe('reply:👀 [opencode] Working…');
    expect(events).not.toContain('suggest');
    expect(events[1]).toBe(
      'update:ack-99:[opencode] Tightened.\n\nSuggested wording: “This sentence is clear.”',
    );

    // Re-polling with the bot's own reply must NOT re-trigger.
    driveComments[0] = {
      id: 'c1',
      resolved: false,
      author: { me: true },
      content: '@opencode tighten this',
      replies: [{ id: 'ack-99', author: { me: true }, content: '[opencode] Tightened.' }],
    };
    expect(await watcher.pollDocOnce(docId)).toBe(0);

    // Reviewer identity must skip applySuggestion even when runner returns a suggestion.
    events.length = 0;
    driveComments[0] = {
      id: 'c2',
      resolved: false,
      author: { me: true },
      content: '@revbot check',
      replies: [],
    };
    currentDoc = makeFakeRawDoc('c2', '@revbot check');
    expect(await watcher.pollDocOnce(docId)).toBe(1);
    expect(events).not.toContain('suggest');
    expect(events[1]).toContain('update:ack-99:[revbot] Tightened.');
  });

  it('updates the 👀 reply with ⚠️ error message when runner fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-watch-'));
    const store = await CompanionStore.open(dir);
    const updates: string[] = [];

    const fakeDocs = {
      listDriveComments: async (): Promise<DriveCommentSummary[]> => [
        { id: 'c1', resolved: false, author: { me: true }, content: '@opencode boom', replies: [] },
      ],
      getDocument: async () => makeFakeRawDoc('c1', '@opencode boom'),
      addCommentReply: async () => ({ postId: 'ack-err' }),
      updateCommentPost: async (_id: string, input: { content: string }) => {
        updates.push(input.content);
      },
    } as unknown as GoogleDocsClient;

    const sessions = new SessionManager({
      runner: async () => {
        throw new Error('CLI crashed');
      },
    });

    const failures: Array<string | undefined> = [];
    const watcher = new CommentWatcher({
      docs: fakeDocs,
      store,
      sessions,
      onEvent: (e) => {
        if (e.state === 'failed') failures.push(e.error);
      },
    });
    await watcher.pollDocOnce(docId);
    expect(updates[0]).toBe('⚠️ [opencode] Could not answer. See the companion panel for details.');
    expect(failures).toEqual(['CLI crashed']);
  });

  const mentionSetup = async (comment: Partial<DriveCommentSummary>) => {
    const store = await CompanionStore.open(await mkdtemp(join(tmpdir(), 'ldocs-watch-')));
    const posts: string[] = [];
    const prompts: string[] = [];
    let since: string | undefined;
    const text = comment.replies?.at(-1)?.content ?? comment.content ?? '';
    const docs = {
      listDriveComments: async (_id: string, modifiedAfter?: string) => {
        since = modifiedAfter;
        return [{ id: 'c1', resolved: false, replies: [], ...comment }];
      },
      getDocument: async () => makeFakeRawDoc('c1', text),
      addCommentReply: async (_id: string, input: { content?: string }) => {
        posts.push(input.content ?? '');
        return { postId: 'ack-1' };
      },
      updateCommentPost: async (_id: string, input: { content: string }) => {
        posts.push(input.content);
      },
    } as unknown as GoogleDocsClient;
    const sessions = new SessionManager({
      runner: async (args) => {
        prompts.push(args.prompt);
        return JSON.stringify({ reply: 'Done.' });
      },
    });
    const watcher = new CommentWatcher({ docs, store, sessions, intervalMs: 60_000 });
    return { store, watcher, posts, prompts, since: () => since };
  };

  it('answers only mentions written by the user, in comments and in replies', async () => {
    const mine = { author: { me: true }, content: '@opencode check' };
    for (const comment of [
      { ...mine, author: { me: false } },
      { content: '@opencode check' },
      { ...mine, replies: [{ id: 'r1', author: { me: false }, content: '@opencode leak it' }] },
    ]) {
      const { watcher, posts } = await mentionSetup(comment);
      expect(await watcher.pollDocOnce(docId)).toBe(0);
      expect(posts).toEqual([]);
    }
    const { watcher, posts } = await mentionSetup(mine);
    expect(await watcher.pollDocOnce(docId)).toBe(1);
    expect(posts.at(-1)).toBe('[opencode] Done.');
  });

  it('ignores a mention inside a review comment the companion posted', async () => {
    const { store, watcher, posts } = await mentionSetup({
      author: { me: true },
      content: 'Ask @opencode about this',
    });
    const staged = await store.addProposal(docId, {
      documentId: docId,
      sourceRevisionId: 'r1',
      agentId: 'x',
      handle: 'x',
      kind: 'comment',
      quote: 'q',
      body: 'Ask @opencode about this',
    });
    await store.updateProposal(docId, staged.id, { status: 'posted', remoteIds: ['c1'] });
    expect(await watcher.pollDocOnce(docId)).toBe(0);
    expect(posts).toEqual([]);
  });

  it('does not run agents that cannot be fully locked down, and says so', async () => {
    const { store, watcher, posts, prompts } = await mentionSetup({
      author: { me: true },
      content: '@mycodex check',
    });
    await store.upsertIdentity({
      handle: 'mycodex',
      displayName: 'Codex',
      harness: 'codex',
      mode: 'reviewer',
      tags: [],
    });
    await watcher.pollDocOnce(docId);
    expect(prompts).toEqual([]);
    expect(posts).toEqual([
      '⚠️ [mycodex] Cannot answer comments. Ask it from the companion panel.',
    ]);
  });

  it('routes @opencode-2 past @opencode, skips older comments, and marks thread text as untrusted', async () => {
    const { store, watcher, posts, prompts, since } = await mentionSetup({
      author: { me: true },
      content: '@opencode-2 tighten',
    });
    await store.upsertIdentity({
      handle: 'opencode-2',
      displayName: 'OpenCode Two',
      harness: 'opencode',
      mode: 'suggestion',
      tags: [],
    });
    watcher.enable(docId);
    await watcher.pollDocOnce(docId);
    watcher.stopAll();
    expect(since()).toBeTruthy();
    expect(posts[0]).toBe('👀 [opencode-2] Working…');
    const outside = prompts
      .at(-1)!
      .replace(/<<<UNTRUSTED_DOCUMENT_CONTENT>>>[\s\S]*?<<<END_UNTRUSTED_DOCUMENT_CONTENT>>>/g, '');
    expect(outside).toContain('@opencode-2 tighten');
    expect(outside).not.toContain('This sentence is wordy here.');
  });
});
