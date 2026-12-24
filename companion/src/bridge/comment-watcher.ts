import { reanchorQuote } from '../core/anchors.js';
import { extractDocModel } from '../core/doc-core.js';
import { checkIdentityMode } from '../core/policy.js';
import type { AgentIdentity, DocModel, OpenComment } from '../core/types.js';
import type { DriveCommentSummary, GoogleDocsClient } from '../google/docs-client.js';
import type { SessionManager } from './session-manager.js';
import type { CompanionStore } from './store.js';

export interface CommentWatcherDeps {
  docs: GoogleDocsClient;
  store: CompanionStore;
  sessions: SessionManager;
  intervalMs?: number;
  onEvent?: (event: { docId: string; commentId: string; handle: string; state: string }) => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isBotOwnedReply(text: string, handles: string[]): boolean {
  const trimmed = text.trim();
  if (trimmed.startsWith('👀 [') || trimmed.startsWith('⚠️ [')) return true;
  return handles.some((h) => trimmed.toLowerCase().startsWith(`[${h.toLowerCase()}] `));
}

function findMentionedIdentity(
  text: string,
  identities: AgentIdentity[],
): AgentIdentity | undefined {
  // Match longest handle first so @opencode-2 beats @opencode.
  const ordered = [...identities].sort((a, b) => b.handle.length - a.handle.length);
  for (const id of ordered) {
    const re = new RegExp(`(^|\\s)@${escapeRegExp(id.handle)}(?=$|[^A-Za-z0-9._-])`, 'i');
    if (re.test(text)) return id;
  }
  return undefined;
}

function latestDrivePost(comment: DriveCommentSummary): { postKey: string; text: string } {
  const replies = comment.replies ?? [];
  if (replies.length > 0) {
    const last = replies[replies.length - 1]!;
    return {
      postKey: `${comment.id}:${last.id ?? replies.length}:${last.modifiedTime ?? ''}`,
      text: last.content ?? '',
    };
  }
  return {
    postKey: `${comment.id}:head:${comment.modifiedTime ?? ''}`,
    text: comment.content ?? '',
  };
}

export class CommentWatcher {
  private readonly docs: GoogleDocsClient;
  private readonly store: CompanionStore;
  private readonly sessions: SessionManager;
  private readonly intervalMs: number;
  private readonly onEvent?: CommentWatcherDeps['onEvent'];
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly modifiedAfterByDoc = new Map<string, string>();
  private readonly inFlight = new Set<string>();
  private readonly handledKeys = new Set<string>();

  constructor(deps: CommentWatcherDeps) {
    this.docs = deps.docs;
    this.store = deps.store;
    this.sessions = deps.sessions;
    this.intervalMs = deps.intervalMs ?? 5_000;
    this.onEvent = deps.onEvent;
  }

  enable(docId: string): void {
    if (this.timers.has(docId)) return;
    // Seed modifiedAfter so enabling the watcher does not replay pre-existing unresolved comments.
    this.modifiedAfterByDoc.set(docId, new Date().toISOString());
    const timer = setInterval(() => {
      void this.pollDocOnce(docId).catch(() => {});
    }, this.intervalMs);
    this.timers.set(docId, timer);
  }

  disable(docId: string): void {
    const timer = this.timers.get(docId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(docId);
    }
    this.modifiedAfterByDoc.delete(docId);
  }

  status(docId: string): { enabled: boolean } {
    return { enabled: this.timers.has(docId) };
  }

  stopAll(): void {
    for (const timer of this.timers.values()) clearInterval(timer);
    this.timers.clear();
    this.modifiedAfterByDoc.clear();
  }

  async pollDocOnce(docId: string): Promise<number> {
    if (this.inFlight.has(docId)) return 0;
    this.inFlight.add(docId);
    try {
      const identities = await this.store.listIdentities();
      if (identities.length === 0) return 0;
      const handles = identities.map((i) => i.handle);

      const since = this.modifiedAfterByDoc.get(docId);
      const driveComments = await this.docs.listDriveComments(docId, since);
      const candidates: Array<{ commentId: string; postKey: string; identity: AgentIdentity }> = [];

      for (const c of driveComments) {
        if (c.resolved) continue;
        const latest = latestDrivePost(c);
        if (!latest.text || this.handledKeys.has(latest.postKey)) continue;
        if (isBotOwnedReply(latest.text, handles)) continue;
        const mentioned = findMentionedIdentity(latest.text, identities);
        if (mentioned) {
          candidates.push({ commentId: c.id, postKey: latest.postKey, identity: mentioned });
        }
      }

      if (candidates.length === 0) return 0;

      const rawDoc = await this.docs.getDocument(docId);
      const model = extractDocModel(rawDoc);
      let processed = 0;

      for (const item of candidates) {
        this.handledKeys.add(item.postKey);
        const thread = model.openComments.find((t) => t.commentId === item.commentId);
        if (!thread) continue;
        processed += 1;
        await this.processThread(docId, model, thread, item.identity);
      }

      return processed;
    } finally {
      this.inFlight.delete(docId);
    }
  }

  private async processThread(
    docId: string,
    model: DocModel,
    thread: OpenComment,
    identity: AgentIdentity,
  ): Promise<void> {
    const prefix = `[${identity.handle}] `;
    let ackPostId: string | null = null;

    this.onEvent?.({
      docId,
      commentId: thread.commentId,
      handle: identity.handle,
      state: 'working',
    });
    try {
      const ack = await this.docs.addCommentReply(docId, {
        commentId: thread.commentId,
        content: `👀 ${prefix}Working…`,
      });
      ackPostId = ack.postId;
    } catch {
      // Proceed even if initial 👀 ack failed.
    }

    try {
      const surrounding = thread.anchor
        ? model.paragraphs.find(
            (p) =>
              p.tabId === thread.anchor!.tabId &&
              p.startIndex <= thread.anchor!.startIndex &&
              p.endIndex >= thread.anchor!.endIndex,
          )
        : undefined;

      // Extract surrounding 32-char context so duplicate quotes re-anchor cleanly.
      let contextBefore: string | undefined;
      let contextAfter: string | undefined;
      const trimmedQuote = thread.quote.trim();
      if (surrounding && trimmedQuote) {
        const idx = surrounding.text.indexOf(trimmedQuote);
        if (idx !== -1) {
          contextBefore = surrounding.text.slice(Math.max(0, idx - 32), idx);
          contextAfter = surrounding.text.slice(
            idx + trimmedQuote.length,
            idx + trimmedQuote.length + 32,
          );
        }
      }

      const history = thread.posts.map((p) => `- ${p.by}: ${p.text}`).join('\n');
      const threadPrompt = [
        `Highlighted quote:\n"""\n${thread.quote || '(whole document)'}\n"""`,
        surrounding ? `Containing paragraph:\n"""\n${surrounding.text}\n"""` : '',
        `Comment thread:\n${history}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const out = await this.sessions.runThreadFork(
        model,
        identity,
        thread.commentId,
        threadPrompt,
        trimmedQuote,
      );

      let note = '';
      if (out.replace && trimmedQuote) {
        const modeCheck = checkIdentityMode(identity.mode, 'suggestion');
        if (modeCheck.allowed) {
          const freshModel = extractDocModel(await this.docs.getDocument(docId));
          const loc = reanchorQuote(freshModel, {
            quote: trimmedQuote,
            tabId: thread.anchor?.tabId,
            contextBefore,
            contextAfter,
          });
          if (loc.status === 'exact' || loc.status === 'remapped') {
            if (loc.overlapsOpaque) {
              note = ' (Skipped inline suggestion: passage overlaps a chip or open suggestion.)';
            } else {
              await this.docs.applySuggestion(docId, {
                tabId: loc.tabId!,
                startIndex: loc.startIndex!,
                endIndex: loc.endIndex!,
                oldText: loc.matchedText ?? trimmedQuote,
                newText: out.replace.trim(),
                requiredRevisionId: freshModel.revisionId,
              });
            }
          } else {
            note = ` (Skipped inline suggestion: anchor ${loc.status}.)`;
          }
        }
      }

      const finalText = `${prefix}${out.reply}${note}`;
      if (ackPostId) {
        await this.docs.updateCommentPost(docId, {
          commentId: thread.commentId,
          postId: ackPostId,
          content: finalText,
        });
      } else {
        await this.docs.addCommentReply(docId, { commentId: thread.commentId, content: finalText });
      }
      this.onEvent?.({
        docId,
        commentId: thread.commentId,
        handle: identity.handle,
        state: 'done',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (ackPostId) {
        await this.docs
          .updateCommentPost(docId, {
            commentId: thread.commentId,
            postId: ackPostId,
            content: `⚠️ ${prefix}Failed: ${msg}`,
          })
          .catch(() => {});
      }
      this.onEvent?.({
        docId,
        commentId: thread.commentId,
        handle: identity.handle,
        state: 'failed',
      });
    }
  }
}
