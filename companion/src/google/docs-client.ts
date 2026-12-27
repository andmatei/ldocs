import {
  compileCommentRequest,
  compileReplyRequest,
  compileSuggestionRequests,
  compileUpdatePostRequest,
} from '../core/diff.js';
import type { TokenProvider } from './auth.js';

const DOCS_BASE = 'https://docs.googleapis.com/v1/documents';
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3/files';
const REQUEST_TIMEOUT_MS = 30_000;

export class PartialWriteError extends Error {
  readonly needsVerification = true;
  readonly commentUpdateState: string;

  constructor(message: string, commentUpdateState: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PartialWriteError';
    this.commentUpdateState = commentUpdateState;
  }
}

export interface DriveCommentSummary {
  id: string;
  author?: { me?: boolean } | undefined;
  resolved?: boolean | undefined;
  content?: string | undefined;
  modifiedTime?: string | undefined;
  replies?:
    | Array<{ id?: string; author?: { me?: boolean }; content?: string; modifiedTime?: string }>
    | undefined;
}

interface BatchUpdateResponse {
  revisionId?: string;
  writeControl?: { requiredRevisionId?: string };
  commentUpdateState?: string;
  replies?: Array<{
    insertComment?: { commentThread?: { commentId?: string } };
    addCommentReply?: { postId?: string; post?: { postId?: string } };
  }>;
  suggestionResponses?: Array<{
    createdSuggestionIds?: string[];
    updatedSummarySuggestionIds?: string[];
  }>;
}

export class GoogleDocsClient {
  private readonly tokens: TokenProvider;
  private readonly fetchImpl: typeof fetch;

  constructor(tokens: TokenProvider, fetchImpl: typeof fetch = globalThis.fetch) {
    this.tokens = tokens;
    this.fetchImpl = fetchImpl;
  }

  private async request<T>(
    url: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; isWrite?: boolean } = {},
    retried = false,
  ): Promise<T> {
    const token = await this.tokens.getAccessToken(retried);
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    const init: RequestInit = {
      method: options.method ?? 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, init);
    } catch (err) {
      if (options.isWrite) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new PartialWriteError(
          `Ambiguous write failure (${msg}); verify in Google Docs before retrying`,
          'NETWORK_AMBIGUOUS',
          { cause: err },
        );
      }
      throw err;
    }

    if (res.status === 401 && !retried) {
      return this.request<T>(url, options, true);
    }

    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const errObj = (json as { error?: { message?: string } })?.error;
      const msg = errObj?.message ?? text.slice(0, 300);
      if (options.isWrite && res.status >= 500) {
        throw new PartialWriteError(
          `Google API ${res.status} (${msg}); verify in Google Docs before retrying`,
          `HTTP_${res.status}`,
        );
      }
      const err = new Error(`Google API ${res.status}: ${msg}`) as Error & { statusCode?: number };
      err.statusCode = res.status;
      throw err;
    }
    return json as T;
  }

  async getDocument(docId: string): Promise<unknown> {
    const id = encodeURIComponent(docId);
    return this.request(
      `${DOCS_BASE}/${id}?includeTabsContent=true&commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED&suggestionsViewMode=SUGGESTIONS_INLINE`,
    );
  }

  async getRevisionId(docId: string): Promise<string> {
    const id = encodeURIComponent(docId);
    const res = await this.request<{ revisionId?: string }>(`${DOCS_BASE}/${id}?fields=revisionId`);
    return res.revisionId ?? '';
  }

  async listDriveComments(docId: string, modifiedAfter?: string): Promise<DriveCommentSummary[]> {
    const id = encodeURIComponent(docId);
    const all: DriveCommentSummary[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 20; page += 1) {
      const params = new URLSearchParams({
        includeDeleted: 'false',
        pageSize: '100',
        fields:
          'nextPageToken,comments(id,author(me),resolved,content,modifiedTime,replies(id,author(me),content,modifiedTime))',
      });
      if (modifiedAfter) params.set('startModifiedTime', modifiedAfter);
      if (pageToken) params.set('pageToken', pageToken);

      const res = await this.request<{ comments?: DriveCommentSummary[]; nextPageToken?: string }>(
        `${DRIVE_BASE}/${id}/comments?${params.toString()}`,
      );
      all.push(...(res.comments ?? []));
      if (!res.nextPageToken) break;
      pageToken = res.nextPageToken;
    }
    return all;
  }

  private assertCommentSaved(
    res: BatchUpdateResponse,
    context: string,
    requireState = false,
  ): void {
    const state = res.commentUpdateState;
    if (requireState && state !== 'ALL_SAVED') {
      throw new PartialWriteError(
        `${context}: commentUpdateState=${state ?? 'MISSING'}`,
        state ?? 'MISSING',
      );
    }
    if (state && state !== 'ALL_SAVED') {
      throw new PartialWriteError(`${context}: commentUpdateState=${state}`, state);
    }
  }

  async insertComment(
    docId: string,
    input: {
      tabId: string;
      startIndex: number;
      endIndex: number;
      content: string;
      requiredRevisionId?: string;
    },
  ): Promise<{ commentId: string | null; revisionId: string }> {
    const id = encodeURIComponent(docId);
    const body: Record<string, unknown> = {
      requests: [compileCommentRequest(input)],
    };
    if (input.requiredRevisionId) {
      body['writeControl'] = { requiredRevisionId: input.requiredRevisionId };
    }
    const res = await this.request<BatchUpdateResponse>(`${DOCS_BASE}/${id}:batchUpdate`, {
      method: 'POST',
      body,
      isWrite: true,
    });
    const commentId = res.replies?.[0]?.insertComment?.commentThread?.commentId ?? null;
    this.assertCommentSaved(res, 'insertComment partial failure', commentId === null);
    return { commentId, revisionId: res.revisionId ?? '' };
  }

  async addCommentReply(
    docId: string,
    input: { commentId: string; content?: string | undefined; resolve?: boolean | undefined },
  ): Promise<{ postId: string | null }> {
    const id = encodeURIComponent(docId);
    const res = await this.request<BatchUpdateResponse>(`${DOCS_BASE}/${id}:batchUpdate`, {
      method: 'POST',
      body: { requests: [compileReplyRequest(input)] },
      isWrite: true,
    });
    this.assertCommentSaved(res, 'addCommentReply partial failure');
    const r0 = res.replies?.[0]?.addCommentReply;
    const postId = r0?.post?.postId ?? r0?.postId ?? null;
    return { postId };
  }

  async updateCommentPost(
    docId: string,
    input: { commentId: string; postId: string; content: string },
  ): Promise<void> {
    const id = encodeURIComponent(docId);
    const res = await this.request<BatchUpdateResponse>(`${DOCS_BASE}/${id}:batchUpdate`, {
      method: 'POST',
      body: { requests: [compileUpdatePostRequest(input)] },
      isWrite: true,
    });
    this.assertCommentSaved(res, 'updateCommentPost partial failure');
  }

  async applySuggestion(
    docId: string,
    input: {
      tabId: string;
      startIndex: number;
      endIndex: number;
      oldText: string;
      newText: string;
      requiredRevisionId: string;
    },
  ): Promise<{ suggestionIds: string[]; revisionId: string }> {
    const id = encodeURIComponent(docId);
    const requests = compileSuggestionRequests(input);
    const writeControl = {
      writeMode: 'SUGGEST' as const,
      requiredRevisionId: input.requiredRevisionId,
    };
    const res = await this.request<BatchUpdateResponse>(`${DOCS_BASE}/${id}:batchUpdate`, {
      method: 'POST',
      body: { requests, writeControl },
      isWrite: true,
    });
    this.assertCommentSaved(res, 'SUGGEST partial failure', true);
    const ids = (res.suggestionResponses ?? []).flatMap((r) => [
      ...(r.createdSuggestionIds ?? []),
      ...(r.updatedSummarySuggestionIds ?? []),
    ]);
    if (ids.length === 0) {
      throw new PartialWriteError(
        'SUGGEST batch returned empty suggestionResponses; verify in Google Docs before retrying',
        res.commentUpdateState ?? 'UNKNOWN',
      );
    }
    return { suggestionIds: [...new Set(ids)], revisionId: res.revisionId ?? '' };
  }
}
