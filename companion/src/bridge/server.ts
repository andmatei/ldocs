import { timingSafeEqual } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { reanchorQuote } from '../core/anchors.js';
import { chunkByHeadings, extractDocModel, parseDocId, searchDoc } from '../core/doc-core.js';
import { checkIdentityMode } from '../core/policy.js';
import type { DocModel, StagedProposal } from '../core/types.js';
import { PartialWriteError, type GoogleDocsClient } from '../google/docs-client.js';
import type { CommentWatcher } from './comment-watcher.js';
import type { SessionManager } from './session-manager.js';
import type { CompanionStore } from './store.js';

export interface BridgeServerDeps {
  store: CompanionStore;
  docs: GoogleDocsClient;
  sessions: SessionManager;
  watcher: CommentWatcher;
  secret: string;
}

const openDocSchema = z.object({ url: z.string().min(1) });

const identitySchema = z.object({
  id: z.string().optional(),
  handle: z.string().min(1).max(64),
  displayName: z.string().min(1).max(120),
  harness: z.enum(['opencode', 'claude', 'codex', 'script']),
  command: z.string().max(400).optional(),
  mode: z.enum(['reviewer', 'suggestion']),
  tags: z.array(z.string().max(40)).default([]),
  systemPrompt: z.string().max(4000).optional(),
  commentPrefix: z.boolean().optional(),
});

const createSessionSchema = z.object({
  url: z.string().min(1),
  agentId: z.string().min(1),
  pinnedContext: z.string().max(8000).optional(),
});

const runSchema = z.object({
  url: z.string().min(1),
  agentId: z.string().min(1),
  prompt: z.string().min(1).max(8000),
  pinnedContext: z.string().max(8000).optional(),
});

const addProposalSchema = z.object({
  agentId: z.string().min(1).default('mcp'),
  handle: z.string().min(1).default('mcp'),
  mode: z.enum(['reviewer', 'suggestion']).optional(),
  kind: z.enum(['comment', 'suggestion']),
  tabId: z.string().optional(),
  quote: z.string().min(1),
  contextBefore: z.string().optional(),
  contextAfter: z.string().optional(),
  body: z.string().min(1),
  replace: z.string().optional(),
});

const patchProposalSchema = z.object({
  kind: z.enum(['comment', 'suggestion']).optional(),
  quote: z.string().min(1).optional(),
  body: z.string().min(1).optional(),
  replace: z.string().optional(),
});

const watcherSchema = z.object({ enabled: z.boolean() });

function safeSecretEqual(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  return /^127\.0\.0\.1(:\d+)?$/.test(hostHeader.trim());
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return /^chrome-extension:\/\/[a-z]{32}$/.test(origin.trim());
}

export async function buildBridgeServer(deps: BridgeServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const docCache = new Map<string, DocModel>();
  const docLocks = new Map<string, Promise<unknown>>();
  const sseClients = new Set<ServerResponse>();

  const emitEvent = (type: string, data: unknown) => {
    const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      if (client.writableEnded) {
        sseClients.delete(client);
      } else {
        client.write(payload);
      }
    }
  };

  deps.watcher.onEvent = (event) => emitEvent('mention', event);

  const withDocLock = async <T>(docId: string, fn: () => Promise<T>): Promise<T> => {
    const prev = docLocks.get(docId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => {
      release = r;
    });
    const chained = prev.then(() => next);
    docLocks.set(docId, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (docLocks.get(docId) === chained) docLocks.delete(docId);
    }
  };

  const loadDoc = async (docId: string, forceRefresh = false): Promise<DocModel> => {
    if (!forceRefresh) {
      const cached = docCache.get(docId);
      if (cached) return cached;
    }
    const model = extractDocModel(await deps.docs.getDocument(docId));
    docCache.set(docId, model);
    return model;
  };

  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (!isAllowedHost(host)) {
      return reply.code(403).send({ error: 'Forbidden host' });
    }
    if (!isAllowedOrigin(origin)) {
      return reply.code(403).send({ error: 'Forbidden origin' });
    }
    if (origin) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      return reply.code(204).send();
    }
    if (req.url === '/health') return;

    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !safeSecretEqual(deps.secret, token)) {
      return reply.code(401).send({ error: 'Invalid or missing bearer pairing token' });
    }
  });

  app.get('/health', async () => ({ ok: true }));

  app.get('/api/v1/events', (req, reply) => {
    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    };
    if (req.headers.origin && isAllowedOrigin(req.headers.origin)) {
      headers['Access-Control-Allow-Origin'] = req.headers.origin;
    }
    raw.writeHead(200, headers);
    raw.write(`event: ready\ndata: {}\n\n`);
    sseClients.add(raw);
    req.raw.on('close', () => {
      sseClients.delete(raw);
    });
  });

  app.get('/api/v1/docs/open', async () => ({ docs: await deps.store.listOpenDocs() }));

  app.post('/api/v1/docs/open', async (req, reply) => {
    const parsed = openDocSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    let docId: string;
    try {
      docId = parseDocId(parsed.data.url);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    const model = await loadDoc(docId, true);
    const sections = chunkByHeadings(model);
    await deps.store.setOpenDoc({
      documentId: model.documentId,
      url: parsed.data.url,
      title: model.title,
      revisionId: model.revisionId,
      updatedAt: new Date().toISOString(),
    });
    return {
      documentId: model.documentId,
      title: model.title,
      revisionId: model.revisionId,
      paragraphCount: model.paragraphs.length,
      openCommentCount: model.openComments.length,
      watcherEnabled: deps.watcher.status(model.documentId).enabled,
      sections: sections.map((s) => ({
        sectionId: s.sectionId,
        tabId: s.tabId,
        tabTitle: s.tabTitle,
        heading: s.heading,
        level: s.level,
        charCount: s.charCount,
      })),
    };
  });

  app.get('/api/v1/docs/:docId/outline', async (req) => {
    const { docId } = req.params as { docId: string };
    const model = await loadDoc(docId, false);
    const sections = chunkByHeadings(model);
    return {
      documentId: model.documentId,
      title: model.title,
      revisionId: model.revisionId,
      openCommentCount: model.openComments.length,
      sections: sections.map((s) => ({
        sectionId: s.sectionId,
        tabId: s.tabId,
        tabTitle: s.tabTitle,
        heading: s.heading,
        level: s.level,
        charCount: s.charCount,
      })),
    };
  });

  app.get('/api/v1/docs/:docId/sections/:sectionId', async (req, reply) => {
    const { docId, sectionId } = req.params as { docId: string; sectionId: string };
    const model = await loadDoc(docId, false);
    const section = chunkByHeadings(model).find((s) => s.sectionId === sectionId);
    if (!section) return reply.code(404).send({ error: `Section ${sectionId} not found` });
    return {
      sectionId: section.sectionId,
      tabId: section.tabId,
      tabTitle: section.tabTitle,
      heading: section.heading,
      revisionId: model.revisionId,
      text: section.paragraphs.map((p) => `[${p.pid}] ${p.text}`).join('\n'),
    };
  });

  app.get('/api/v1/docs/:docId/search', async (req) => {
    const { docId } = req.params as { docId: string };
    const q = String((req.query as { q?: string }).q ?? '');
    const model = await loadDoc(docId, false);
    return { revisionId: model.revisionId, hits: searchDoc(model, q) };
  });

  app.get('/api/v1/identities', async () => ({ identities: await deps.store.listIdentities() }));

  app.post('/api/v1/identities', async (req, reply) => {
    const parsed = identitySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    try {
      const saved = await deps.store.upsertIdentity(parsed.data);
      emitEvent('identities', { identities: await deps.store.listIdentities() });
      return reply.code(200).send({ identity: saved });
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.delete('/api/v1/identities/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = await deps.store.deleteIdentity(id);
    if (!ok) return reply.code(404).send({ error: 'Identity not found' });
    emitEvent('identities', { identities: await deps.store.listIdentities() });
    return { deleted: true };
  });

  app.get('/api/v1/sessions', async (req) => {
    const docId = (req.query as { docId?: string }).docId;
    return { sessions: deps.sessions.listSessions(docId) };
  });

  app.post('/api/v1/sessions', async (req, reply) => {
    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    const identity = await deps.store.getIdentity(parsed.data.agentId);
    if (!identity) return reply.code(404).send({ error: 'Identity not found' });
    const docId = parseDocId(parsed.data.url);
    const model = await loadDoc(docId, true);
    const session = deps.sessions.createOrGetSession(model, identity, parsed.data.pinnedContext);
    emitEvent('sessions', { docId, sessions: deps.sessions.listSessions(docId) });
    return { session };
  });

  app.delete('/api/v1/sessions/:docId/:agentId', async (req) => {
    const { docId, agentId } = req.params as { docId: string; agentId: string };
    const stopped = deps.sessions.stopSession(docId, agentId);
    emitEvent('sessions', { docId, sessions: deps.sessions.listSessions(docId) });
    return { stopped };
  });

  app.post('/api/v1/runs', async (req, reply) => {
    const parsed = runSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    const identity = await deps.store.getIdentity(parsed.data.agentId);
    if (!identity) return reply.code(404).send({ error: 'Identity not found' });

    const docId = parseDocId(parsed.data.url);
    const model = await loadDoc(docId, true);
    const { session, proposals: rawProposals } = await deps.sessions.runTurn(
      model,
      identity,
      parsed.data.prompt,
      parsed.data.pinnedContext,
    );

    const staged = [];
    for (const p of rawProposals) {
      const modeCheck = checkIdentityMode(identity.mode, p.kind);
      const kind = modeCheck.allowed ? p.kind : 'comment';
      const anchor = reanchorQuote(model, {
        quote: p.quote,
        tabId: p.tabId,
        contextBefore: p.contextBefore,
        contextAfter: p.contextAfter,
      });
      const item = await deps.store.addProposal(docId, {
        documentId: docId,
        sourceRevisionId: model.revisionId,
        agentId: identity.id,
        handle: identity.handle,
        kind,
        tabId: anchor.tabId ?? p.tabId,
        quote: p.quote,
        contextBefore: p.contextBefore ?? anchor.contextBefore,
        contextAfter: p.contextAfter ?? anchor.contextAfter,
        body: p.body,
        replace: kind === 'suggestion' ? p.replace : undefined,
        anchorStatus: anchor.status,
        overlapsOpaque: anchor.overlapsOpaque,
      });
      staged.push(item);
    }

    emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
    emitEvent('sessions', { docId, sessions: deps.sessions.listSessions(docId) });
    return { documentId: docId, revisionId: model.revisionId, session, proposals: staged };
  });

  app.get('/api/v1/docs/:docId/proposals', async (req) => {
    const { docId } = req.params as { docId: string };
    return { proposals: await deps.store.listProposals(docId) };
  });

  app.post('/api/v1/docs/:docId/proposals', async (req, reply) => {
    const { docId } = req.params as { docId: string };
    const parsed = addProposalSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    const identity =
      (await deps.store.findIdentityByIdOrHandle(parsed.data.agentId)) ??
      (await deps.store.findIdentityByIdOrHandle(parsed.data.handle));
    const effectiveMode = identity?.mode ?? parsed.data.mode ?? 'reviewer';
    const modeCheck = checkIdentityMode(effectiveMode, parsed.data.kind);
    if (!modeCheck.allowed) return reply.code(403).send({ error: modeCheck.reason });
    if (parsed.data.kind === 'suggestion' && !parsed.data.replace?.trim()) {
      return reply.code(400).send({ error: 'Suggestion proposals require non-empty replace text' });
    }

    const model = await loadDoc(docId, false);
    const anchor = reanchorQuote(model, {
      quote: parsed.data.quote,
      tabId: parsed.data.tabId,
      contextBefore: parsed.data.contextBefore,
      contextAfter: parsed.data.contextAfter,
    });
    const proposal = await deps.store.addProposal(docId, {
      documentId: docId,
      sourceRevisionId: model.revisionId,
      agentId: identity?.id ?? parsed.data.agentId,
      handle: identity?.handle ?? parsed.data.handle,
      kind: parsed.data.kind,
      tabId: anchor.tabId ?? parsed.data.tabId,
      quote: parsed.data.quote,
      contextBefore: parsed.data.contextBefore ?? anchor.contextBefore,
      contextAfter: parsed.data.contextAfter ?? anchor.contextAfter,
      body: parsed.data.body,
      replace: parsed.data.replace,
      anchorStatus: anchor.status,
      overlapsOpaque: anchor.overlapsOpaque,
    });
    emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
    return reply.code(201).send({ proposal });
  });

  app.patch('/api/v1/docs/:docId/proposals/:id', async (req, reply) => {
    const { docId, id } = req.params as { docId: string; id: string };
    const parsed = patchProposalSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    return withDocLock(docId, async () => {
      const existing = (await deps.store.listProposals(docId)).find((p) => p.id === id);
      if (!existing) return reply.code(404).send({ error: 'Proposal not found' });
      if (
        existing.status === 'posted' ||
        existing.status === 'posting' ||
        existing.status === 'needs_verification'
      ) {
        return reply.code(409).send({
          error: `Cannot edit proposal in status "${existing.status}"`,
          proposal: existing,
        });
      }
      const patch: Partial<Pick<StagedProposal, 'kind' | 'quote' | 'body' | 'replace' | 'error'>> =
        {};
      if (parsed.data.kind !== undefined) {
        patch.kind = parsed.data.kind;
        patch.error = undefined;
      }
      if (parsed.data.quote !== undefined) patch.quote = parsed.data.quote;
      if (parsed.data.body !== undefined) patch.body = parsed.data.body;
      if (parsed.data.replace !== undefined) patch.replace = parsed.data.replace;
      const updated = await deps.store.updateProposal(docId, id, patch);
      emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
      return { proposal: updated };
    });
  });

  app.delete('/api/v1/docs/:docId/proposals/:id', async (req, reply) => {
    const { docId, id } = req.params as { docId: string; id: string };
    const ok = await deps.store.deleteProposal(docId, id);
    if (!ok) return reply.code(404).send({ error: 'Proposal not found' });
    emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
    return { deleted: true };
  });

  app.post('/api/v1/docs/:docId/proposals/:id/post', async (req, reply) => {
    const { docId, id } = req.params as { docId: string; id: string };
    return withDocLock(docId, async () => {
      const list = await deps.store.listProposals(docId);
      const item = list.find((p) => p.id === id);
      if (!item) return reply.code(404).send({ error: 'Proposal not found' });
      if (item.status === 'posted' || item.status === 'posting') {
        return reply
          .code(409)
          .send({ error: `Proposal is already ${item.status}`, proposal: item });
      }
      if (item.status === 'needs_verification') {
        return reply.code(409).send({
          error: 'Proposal had a partial write earlier; verify in Google Docs before retrying',
          proposal: item,
        });
      }

      const identity =
        (await deps.store.findIdentityByIdOrHandle(item.agentId)) ??
        (await deps.store.findIdentityByIdOrHandle(item.handle));
      const textPrefix = identity?.commentPrefix ? `[${item.handle}] ` : '';

      const freshModel = await loadDoc(docId, true);
      const anchor = reanchorQuote(freshModel, {
        quote: item.quote,
        tabId: item.tabId,
        contextBefore: item.contextBefore,
        contextAfter: item.contextAfter,
      });

      if (anchor.status === 'ambiguous' || anchor.status === 'orphaned') {
        const drifted = await deps.store.updateProposal(docId, id, {
          anchorStatus: anchor.status,
          overlapsOpaque: false,
          error: `Anchor ${anchor.status} (${anchor.candidateCount} matches) on latest revision`,
        });
        emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
        return reply.code(409).send({ error: drifted?.error, proposal: drifted });
      }

      if (item.kind === 'suggestion' && anchor.overlapsOpaque) {
        const blocked = await deps.store.updateProposal(docId, id, {
          anchorStatus: anchor.status,
          overlapsOpaque: true,
          error:
            'Quote overlaps a smart chip or open suggestion; post as an anchored comment instead.',
        });
        emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
        return reply.code(409).send({ error: blocked?.error, proposal: blocked });
      }

      await deps.store.updateProposal(docId, id, { status: 'posting', error: undefined });

      try {
        if (item.kind === 'suggestion') {
          if (!item.replace?.trim()) {
            throw new Error('Suggestion requires replacement text');
          }
          const matchedText = anchor.matchedText ?? item.quote.trim();
          const res = await deps.docs.applySuggestion(docId, {
            tabId: anchor.tabId!,
            startIndex: anchor.startIndex!,
            endIndex: anchor.endIndex!,
            oldText: matchedText,
            newText: item.replace.trim(),
            requiredRevisionId: freshModel.revisionId,
          });
          const done = await deps.store.updateProposal(docId, id, {
            status: 'posted',
            postedAt: new Date().toISOString(),
            anchorStatus: anchor.status,
            remoteIds: res.suggestionIds,
            error: undefined,
          });
          emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
          return { proposal: done };
        }

        const res = await deps.docs.insertComment(docId, {
          tabId: anchor.tabId!,
          startIndex: anchor.startIndex!,
          endIndex: anchor.endIndex!,
          content: `${textPrefix}${item.body}`,
          requiredRevisionId: freshModel.revisionId,
        });
        const done = await deps.store.updateProposal(docId, id, {
          status: 'posted',
          postedAt: new Date().toISOString(),
          anchorStatus: anchor.status,
          remoteIds: res.commentId ? [res.commentId] : [],
          error: undefined,
        });
        emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
        return { proposal: done };
      } catch (err) {
        if (err instanceof PartialWriteError) {
          const flagged = await deps.store.updateProposal(docId, id, {
            status: 'needs_verification',
            error: err.message,
          });
          emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
          return reply.code(502).send({ error: err.message, proposal: flagged });
        }
        const msg = err instanceof Error ? err.message : String(err);
        const failed = await deps.store.updateProposal(docId, id, {
          status: 'failed',
          error: msg,
        });
        emitEvent('proposals', { docId, proposals: await deps.store.listProposals(docId) });
        return reply.code(500).send({ error: msg, proposal: failed });
      }
    });
  });

  app.post('/api/v1/docs/:docId/watcher', async (req, reply) => {
    const { docId } = req.params as { docId: string };
    const parsed = watcherSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    if (parsed.data.enabled) deps.watcher.enable(docId);
    else deps.watcher.disable(docId);
    const status = deps.watcher.status(docId);
    emitEvent('watcher', { docId, ...status });
    return status;
  });

  app.addHook('onClose', async () => {
    deps.watcher.stopAll();
    for (const client of sseClients) client.end();
    sseClients.clear();
  });

  return app;
}
