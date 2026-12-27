import { describe, expect, it } from 'vitest';
import { createGcloudAdcProvider, type TokenProvider } from '../../src/google/auth.js';
import { GoogleDocsClient, PartialWriteError } from '../../src/google/docs-client.js';

function fakeProvider(tokens: string[] = ['tok-1']): TokenProvider {
  let i = 0;
  return {
    async getAccessToken(forceRefresh?: boolean) {
      if (forceRefresh && i < tokens.length - 1) i += 1;
      return tokens[i]!;
    },
  };
}

describe('GoogleDocsClient', () => {
  it('constructs a gcloud ADC TokenProvider without invoking network in constructor', () => {
    const provider = createGcloudAdcProvider();
    expect(typeof provider.getAccessToken).toBe('function');
  });

  it('fetches full doc with includeTabsContent, COMMENTS_VIEW_MODE_INCLUDED, and SUGGESTIONS_INLINE', async () => {
    const calls: Array<{ url: string; init?: RequestInit | undefined }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ documentId: 'doc1', revisionId: 'r1', tabs: [] }), {
        status: 200,
      });
    };

    const client = new GoogleDocsClient(fakeProvider(), fetchImpl);
    await client.getDocument('doc1');
    expect(calls[0]?.url).toContain('includeTabsContent=true');
    expect(calls[0]?.url).toContain('commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED');
    expect(calls[0]?.url).toContain('suggestionsViewMode=SUGGESTIONS_INLINE');
  });

  it('applies SUGGEST edits with writeMode=SUGGEST and requiredRevisionId, and checks createdSuggestionIds', async () => {
    let sentBody: Record<string, unknown> | undefined;
    const fetchImpl: typeof fetch = async (_input, init) => {
      sentBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          revisionId: 'r2',
          commentUpdateState: 'ALL_SAVED',
          suggestionResponses: [{ createdSuggestionIds: ['s-1'] }],
        }),
        { status: 200 },
      );
    };

    const client = new GoogleDocsClient(fakeProvider(), fetchImpl);
    const result = await client.applySuggestion('doc1', {
      tabId: 't.0',
      startIndex: 10,
      endIndex: 20,
      oldText: 'old phrase',
      newText: 'new phrase',
      requiredRevisionId: 'r1',
    });

    expect(sentBody?.['writeControl']).toEqual({ writeMode: 'SUGGEST', requiredRevisionId: 'r1' });
    expect(result.suggestionIds).toEqual(['s-1']);
    expect(result.revisionId).toBe('r2');
  });

  it('throws non-retryable PartialWriteError on ALL_FAILED_UNKNOWN_REASON', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ commentUpdateState: 'ALL_FAILED_UNKNOWN_REASON' }), {
        status: 200,
      });

    const client = new GoogleDocsClient(fakeProvider(), fetchImpl);
    await expect(
      client.insertComment('doc1', {
        tabId: 't.0',
        startIndex: 1,
        endIndex: 5,
        content: 'check this',
        requiredRevisionId: 'r1',
      }),
    ).rejects.toBeInstanceOf(PartialWriteError);

    try {
      await client.applySuggestion('doc1', {
        tabId: 't.0',
        startIndex: 1,
        endIndex: 5,
        oldText: 'abcd',
        newText: 'wxyz',
        requiredRevisionId: 'r1',
      });
      expect.unreachable('should have thrown PartialWriteError');
    } catch (err) {
      expect(err).toBeInstanceOf(PartialWriteError);
      expect((err as PartialWriteError).needsVerification).toBe(true);
    }
  });

  it('handles addCommentReply postId extraction, updateCommentPost, and lightweight Drive comments.list', async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
      calls.push({ url, body });
      if (url.includes('drive/v3/files')) {
        return new Response(
          JSON.stringify({
            comments: [{ id: 'c1', resolved: false, content: '@opencode help', replies: [] }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          commentUpdateState: 'ALL_SAVED',
          replies: [{ addCommentReply: { post: { postId: 'post-42' } } }],
        }),
        { status: 200 },
      );
    };

    const client = new GoogleDocsClient(fakeProvider(), fetchImpl);
    const reply = await client.addCommentReply('doc1', { commentId: 'c1', content: '👀 working' });
    expect(reply.postId).toBe('post-42');

    await client.updateCommentPost('doc1', { commentId: 'c1', postId: 'post-42', content: 'done' });
    expect(calls[1]?.body).toEqual({
      requests: [{ updateCommentPost: { commentId: 'c1', postId: 'post-42', content: 'done' } }],
    });

    const comments = await client.listDriveComments('doc1');
    expect(calls[2]?.url).toContain('drive/v3/files/doc1/comments');
    expect(calls[2]?.url).toContain('includeDeleted=false');
    expect(comments[0]?.id).toBe('c1');
  });

  it('retries once on 401 after forcing token refresh', async () => {
    let attempts = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      attempts += 1;
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth === 'Bearer expired') return new Response('unauthorized', { status: 401 });
      return new Response(JSON.stringify({ documentId: 'doc1', revisionId: 'r1', tabs: [] }), {
        status: 200,
      });
    };

    const client = new GoogleDocsClient(fakeProvider(['expired', 'fresh']), fetchImpl);
    await client.getDocument('doc1');
    expect(attempts).toBe(2);
  });

  it('I3 & I5: wraps 5xx/network batchUpdate failures and missing commentUpdateState in PartialWriteError, and paginates Drive comments', async () => {
    const netFailFetch: typeof fetch = async () => {
      throw new Error('socket hang up');
    };
    const c1 = new GoogleDocsClient(fakeProvider(), netFailFetch);
    await expect(
      c1.applySuggestion('doc1', {
        tabId: 't.0',
        startIndex: 1,
        endIndex: 5,
        oldText: 'abcd',
        newText: 'wxyz',
        requiredRevisionId: 'r1',
      }),
    ).rejects.toBeInstanceOf(PartialWriteError);

    const status503Fetch: typeof fetch = async () => new Response('unavailable', { status: 503 });
    const c2 = new GoogleDocsClient(fakeProvider(), status503Fetch);
    await expect(
      c2.insertComment('doc1', { tabId: 't.0', startIndex: 1, endIndex: 5, content: 'hi' }),
    ).rejects.toBeInstanceOf(PartialWriteError);

    const emptyReplyFetch: typeof fetch = async () =>
      new Response(JSON.stringify({}), { status: 200 });
    const c3 = new GoogleDocsClient(fakeProvider(), emptyReplyFetch);
    await expect(
      c3.insertComment('doc1', { tabId: 't.0', startIndex: 1, endIndex: 5, content: 'hi' }),
    ).rejects.toBeInstanceOf(PartialWriteError);

    let page = 0;
    const pagedFetch: typeof fetch = async (input) => {
      page += 1;
      const url = String(input);
      if (page === 1) {
        return new Response(JSON.stringify({ comments: [{ id: 'c1' }], nextPageToken: 'tok-p2' }), {
          status: 200,
        });
      }
      expect(url).toContain('pageToken=tok-p2');
      return new Response(JSON.stringify({ comments: [{ id: 'c2' }] }), { status: 200 });
    };
    const c4 = new GoogleDocsClient(fakeProvider(), pagedFetch);
    const all = await c4.listDriveComments('doc1');
    expect(all.map((x) => x.id)).toEqual(['c1', 'c2']);
  });

  it('asks Drive who wrote each comment and reply', async () => {
    let fields = '';
    const client = new GoogleDocsClient(fakeProvider(), async (input) => {
      fields = new URL(String(input)).searchParams.get('fields') ?? '';
      return new Response(JSON.stringify({ comments: [] }), { status: 200 });
    });
    await client.listDriveComments('doc1');
    expect(fields.match(/author\(me\)/g)).toHaveLength(2);
  });
});
