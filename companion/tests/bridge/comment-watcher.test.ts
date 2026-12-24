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

  it('posts 👀 working reply, applies SUGGEST in suggestion mode, updates reply in place, and respects reviewer mode', async () => {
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
      { id: 'c1', resolved: false, content: '@opencode tighten this', replies: [] },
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
    expect(events[1]).toBe('suggest');
    expect(events[2]).toBe('update:ack-99:[opencode] Tightened.');

    // Re-polling with the bot's own reply must NOT re-trigger.
    driveComments[0] = {
      id: 'c1',
      resolved: false,
      content: '@opencode tighten this',
      replies: [{ id: 'ack-99', content: '[opencode] Tightened.' }],
    };
    expect(await watcher.pollDocOnce(docId)).toBe(0);

    // Reviewer identity must skip applySuggestion even when runner returns a suggestion.
    events.length = 0;
    driveComments[0] = { id: 'c2', resolved: false, content: '@revbot check', replies: [] };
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
        { id: 'c1', resolved: false, content: '@opencode boom', replies: [] },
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

    const watcher = new CommentWatcher({ docs: fakeDocs, store, sessions });
    await watcher.pollDocOnce(docId);
    expect(updates[0]).toContain('⚠️ [opencode] Failed: CLI crashed');
  });
});
