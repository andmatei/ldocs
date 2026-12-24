# ldocs Companion PR 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build PR 1 of `ldocs-companion` — a local loopback bridge (`gcloud` ADC, surgical Google Docs API v1 engine, warm per-Doc OpenCode sessions, 4-tool read-only Docs MCP, optional `@handle` comment watcher) and a bundled Chrome MV3 Side Panel with multi-agent identity management and private staging.

**Architecture:** Pure TypeScript `doc-core` handles Tab→Heading tree chunking, clean-text ↔ `SUGGESTIONS_INLINE` UTF-16 offset mapping, semantic re-anchoring, and minimal word-level `SUGGEST` diffing with zero I/O imports. A Fastify loopback bridge (`127.0.0.1:43120`) owns the `gcloud` ADC `TokenProvider`, serialized per-Doc writes, warm OpenCode sessions (`--session` / `--fork`, 10m idle TTL), optional Drive `comments.list` watching, and serves both the bundled MV3 side panel (over HTTP + SSE authenticated with an out-of-band pairing token) and already-running CLI sessions (through a thin stdio Docs MCP shim).

**Tech Stack:** TypeScript, Node 22+, Fastify, React 19, Vite, `@modelcontextprotocol/sdk` (`^1.32.3`), Zod (`^4.4.3`), Vitest, ESLint, pnpm. Raw `fetch` for Google Docs/Drive REST APIs (no `googleapis` dependency so Sept 2026 `writeMode: SUGGEST` / `insertComment` fields cannot be stripped).

**Spec:** `companion/docs/designs/2026-12-24-companion-pr1-design.md` (parent brief: `companion/concepts_brief.md`)

## Global Constraints

- `companion/` is a standalone pnpm workspace member (`ldocs-companion`); root `src/` (parked Lexical editor) is never imported or modified.
- `companion/src/core/**` must not import `node:*`, `src/google/**`, `src/bridge/**`, `src/mcp/**`, `src/extension/**`, `react`, or `react-dom`.
- Bridge binds `127.0.0.1` only (default port `43120`, `LDOCS_COMPANION_PORT` override, `0` in tests), validates `Host` and `Origin`, and authenticates all API/SSE routes with an out-of-band pairing bearer token stored in `install.json` (`0600`).
- `SessionManager` idle TTL defaults to `600000` ms (`LDOCS_COMPANION_SESSION_TTL_MS`); resets base session if >30% of paragraphs changed since last turn.
- Re-anchoring context window is 32 UTF-16 units on each side, whitespace-normalized, case-sensitive; unique match required or marked `ambiguous` / `orphaned`.
- `writeMode: SUGGEST` edits use minimal word-level diffs clamped before trailing `\n`, require `writeControl.requiredRevisionId`, verify `commentUpdateState === 'ALL_SAVED'` and non-empty `createdSuggestionIds`, and refuse ranges overlapping opaque elements or open suggestions.
- MV3 side panel: `manifest_version: 3`, `permissions: ["sidePanel", "tabs", "storage"]`, `host_permissions: ["https://docs.google.com/*", "http://127.0.0.1/*"]`, `openPanelOnActionClick: true` (no `default_popup`), stateless service worker, `textContent`-only rendering (no `innerHTML`), native `<dialog>` confirmations, `color-scheme: light dark` + `light-dark()`, container queries, `aria-live="polite"`.
- Node engine `>=22`; match root `package.json` versions for shared packages.

## Review Focus

- **Pending `suggestedDeletionIds` right before a quoted phrase (and non-BMP emoji offsets).** A reasonable person expects `locateQuote` to resolve the exact `SUGGESTIONS_INLINE` UTF-16 start/end of the visible phrase, never landing inside the skipped deletion run or off by one on emoji. Pinned in Task 2.
- **Empty Doc, or a Doc formatted with bold paragraphs and zero Heading styles.** A reasonable person expects clean paragraph-window chunks (~5,000 chars) and an empty outline without crashing. Pinned in Task 2.
- **Duplicate quoted phrase after a collaborator edits the Doc.** A reasonable person expects unique 32-char prefix/suffix context to remap cleanly, and duplicate context to be marked `ambiguous` — never silently attaching to the wrong paragraph. Pinned in Task 3.
- **Proposed `SUGGEST` edit overlapping a smart chip, `@mention`, or someone's open suggestion.** A reasonable person expects the writer to refuse `SUGGEST` cleanly so the UI can downgrade it to an anchored comment instead of corrupting the Doc. Pinned in Task 3.
- **Google `batchUpdate` returning `commentUpdateState: "ALL_FAILED_UNKNOWN_REASON"`.** A reasonable person expects a non-retryable `PartialWriteError` that moves the staged proposal to `needs_verification` rather than auto-retrying and duplicating edits. Pinned in Task 4.

---

### Task 1: Workspace scaffolding, spike cleanup, and core boundary gate

**Files:**
- Modify: `pnpm-workspace.yaml`, `eslint.config.js`, `tests/architecture/boundaries.test.ts`
- Remove: `companion/spikes/**` (retire throwaway prototypes)
- Create: `companion/package.json`, `companion/tsconfig.json`, `companion/tsconfig.server.json`, `companion/vite.config.ts`, `companion/vitest.config.ts`, `companion/eslint.config.js`
- Test: `companion/tests/architecture/core-boundaries.test.ts`

**Interfaces:**
- Consumes: root `tsconfig.base.json`.
- Produces: `ldocs-companion` workspace package with scripts `build`, `build:server`, `build:extension`, `test`, `lint`, `typecheck`, `start`, `mcp`.

- [ ] **Step 1: Update root boundaries test to expect `companion` as the sole workspace member**

In `tests/architecture/boundaries.test.ts`, replace the `'remains a single-package repository'` test with:

```ts
  it('declares companion as the sole workspace member', () => {
    const pnpmWorkspace = readFileSync(resolve(projectRoot, 'pnpm-workspace.yaml'), 'utf8');
    expect(pnpmWorkspace).toMatch(/^\s*packages:\s*$/m);
    expect(pnpmWorkspace).toMatch(/^\s*-\s*["']?companion["']?\s*$/m);
  });
```

- [ ] **Step 2: Run root boundaries test to verify it fails**

Run: `pnpm test tests/architecture/boundaries.test.ts`
Expected: FAIL — `pnpm-workspace.yaml` has no `packages:` key.

- [ ] **Step 3: Configure workspace, ignore `companion/**` in root ESLint, remove `companion/spikes/`, and scaffold `companion/` configs**

1. Add `packages:\n  - companion` to `pnpm-workspace.yaml` alongside `allowBuilds`.
2. Add `'companion/**'` to `ignores` in root `eslint.config.js`.
3. Remove `companion/spikes/` (retiring throwaway prototypes).
4. Create `companion/package.json` (`name: "ldocs-companion"`, `private: true`, `type: "module"`, `engines.node: ">=22"`), dependencies: `fastify: "^5.12.0"`, `@modelcontextprotocol/sdk: "^1.32.3"`, `zod: "^4.4.3"`, `react: "^19.2.8"`, `react-dom: "^19.2.8"`; devDependencies matching root (`typescript`, `tsx`, `vite`, `@vitejs/plugin-react`, `vitest`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-import-x`, `globals`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/chrome`, `prettier`).
5. Create `companion/tsconfig.json` (extension/React + `src/core`, `moduleResolution: "Bundler"`, `jsx: "react-jsx"`, `noEmit`), `companion/tsconfig.server.json` (Node server/MCP + `src/core`, `moduleResolution: "NodeNext"`, `outDir: "dist/server"`), `companion/vitest.config.ts`, `companion/vite.config.ts` (multi-entry MV3 build outputting `sidepanel.html`, `service-worker.js`, and copying `manifest.json` into `dist/extension/`), and `companion/eslint.config.js` (forbidding `src/core/**` from importing `node:*`, `google/`, `bridge/`, `mcp/`, `extension/`, `react`, `react-dom`).
6. Create `companion/tests/architecture/core-boundaries.test.ts` asserting no file in `companion/src/core/` matches forbidden imports.
7. Run `pnpm install`.

- [ ] **Step 4: Run verification tests**

Run: `pnpm test tests/architecture/boundaries.test.ts && pnpm --filter ldocs-companion test core-boundaries && pnpm lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml eslint.config.js tests/architecture/boundaries.test.ts companion pnpm-lock.yaml
git commit -m "feat(companion): scaffold ldocs-companion workspace package"
```

---

### Task 2: Pure `doc-core` — types, Doc extraction, Tab→Heading chunker, and UTF-16 offset map

**Files:**
- Create: `companion/src/core/types.ts`, `companion/src/core/doc-core.ts`
- Test: `companion/tests/core/doc-core.test.ts`

**Interfaces:**
- Consumes: nothing (pure TypeScript).
- Produces:
  - `types.ts`: `AgentIdentity`, `AgentHarness`, `AgentMode`, `ProposalKind`, `ProposalStatus`, `ProposalV1`, `StagedProposal`, `TextRunMap`, `DocParagraph`, `DocSection`, `OpenComment`, `DocModel`, `AnchorResolution`, `SessionSummary`.
  - `doc-core.ts`: `parseDocId(input: string): string`, `extractDocModel(rawDoc: unknown): DocModel`, `chunkByHeadings(model: DocModel, maxSectionChars?: number): DocSection[]`, `searchDoc(model: DocModel, query: string): Array<{ pid: string; tabId: string; sectionId: string; snippet: string }>`, `renderCompactDoc(model: DocModel, maxChars?: number): string`, `cleanOffsetToDocIndex(runs: TextRunMap[], cleanPos: number, isEnd?: boolean): number | null`.

- [ ] **Step 1: Write failing tests covering extraction, deletion-boundary UTF-16 + emoji, heading chunks, and heading-less/empty fallback**

Create `companion/tests/core/doc-core.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  chunkByHeadings,
  cleanOffsetToDocIndex,
  extractDocModel,
  parseDocId,
  searchDoc,
} from '../../src/core/doc-core.js';

describe('doc-core', () => {
  it('parses Doc IDs from URLs and raw IDs', () => {
    const id = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';
    expect(parseDocId(`https://docs.google.com/document/d/${id}/edit?tab=t.0`)).toBe(id);
    expect(parseDocId(id)).toBe(id);
    expect(() => parseDocId('not-a-doc')).toThrow();
  });

  it('skips pending suggestedDeletionIds and maps UTF-16 boundaries across deletions and emoji', () => {
    const raw = {
      documentId: 'doc12345678901234567890',
      title: 'T',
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
                      { startIndex: 1, endIndex: 5, textRun: { content: 'a😀 ' } },
                      { startIndex: 5, endIndex: 9, textRun: { content: 'old ', suggestedDeletionIds: ['s1'] } },
                      { startIndex: 9, endIndex: 15, textRun: { content: 'world\n' } },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
    };
    const model = extractDocModel(raw);
    const p = model.paragraphs[0]!;
    expect(p.text).toBe('a😀 world');
    const worldIdx = p.text.indexOf('world');
    expect(cleanOffsetToDocIndex(p.runs, worldIdx, false)).toBe(9);
    expect(cleanOffsetToDocIndex(p.runs, worldIdx + 5, true)).toBe(14);
  });

  it('handles empty docs and heading-less docs via paragraph-window chunking', () => {
    const empty = extractDocModel({ documentId: 'd'.repeat(22), title: 'Empty', revisionId: 'r0', tabs: [] });
    expect(chunkByHeadings(empty)).toEqual([]);

    const longBody = Array.from({ length: 12 }, (_, i) => ({
      startIndex: i * 100 + 1,
      endIndex: (i + 1) * 100,
      paragraph: {
        paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
        elements: [{ startIndex: i * 100 + 1, endIndex: (i + 1) * 100, textRun: { content: `P${i} ${'x'.repeat(80)}\n` } }],
      },
    }));
    const model = extractDocModel({
      documentId: 'd'.repeat(22),
      title: 'No Headings',
      revisionId: 'r1',
      tabs: [{ tabProperties: { tabId: 't.0', title: 'Main' }, documentTab: { body: { content: longBody } } }],
    });
    const sections = chunkByHeadings(model, 300);
    expect(sections.length).toBeGreaterThan(2);
    expect(searchDoc(model, 'P5')[0]?.pid).toBe('p6');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test doc-core`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `companion/src/core/types.ts` and `companion/src/core/doc-core.ts`**

Walk nested `tabs` + `childTabs` and table cells; exclude `suggestedDeletionIds` runs from `cleanText` while recording `{ cleanStart, docStart, docEnd, text, opaque, hasSuggestion }` per run (JavaScript string `.length` IS UTF-16 code units, matching Docs API indexes). `cleanOffsetToDocIndex` uses `[cleanStart, end)` for start offsets and `(cleanStart, end]` for end offsets. `chunkByHeadings` splits by `Tab` then `HEADING_1..6`/`TITLE` and subdivides any section exceeding `maxSectionChars` (default `5000`) on paragraph boundaries.

- [ ] **Step 4: Run test and typecheck**

Run: `pnpm --filter ldocs-companion test doc-core && pnpm --filter ldocs-companion typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/core/types.ts companion/src/core/doc-core.ts companion/tests/core/doc-core.test.ts
git commit -m "feat(companion): add doc-core model, heading chunker, and UTF-16 map"
```

---

### Task 3: Pure `doc-core` — semantic re-anchoring, word-level `SUGGEST` diff compiler, and mode policy

**Files:**
- Create: `companion/src/core/anchors.ts`, `companion/src/core/diff.ts`, `companion/src/core/policy.ts`
- Test: `companion/tests/core/anchors-diff-policy.test.ts`

**Interfaces:**
- Consumes: `DocModel`, `ProposalV1`, `AgentMode`, `AnchorResolution` from Task 2.
- Produces:
  - `anchors.ts`: `reanchorQuote(model: DocModel, input: { quote: string; tabId?: string; contextBefore?: string; contextAfter?: string }): AnchorResolution` (statuses `'exact' | 'remapped' | 'ambiguous' | 'orphaned'`, includes `overlapsOpaque: boolean`).
  - `diff.ts`: `compileSuggestionRequests(input: { tabId: string; startIndex: number; endIndex: number; oldText: string; newText: string }): Array<Record<string, unknown>>`, `compileCommentRequest(input: { tabId: string; startIndex: number; endIndex: number; content: string }): Record<string, unknown>`, `compileReplyRequest(input: { commentId: string; content?: string; resolve?: boolean }): Record<string, unknown>`, `compileUpdatePostRequest(input: { commentId: string; postId: string; content: string }): Record<string, unknown>`.
  - `policy.ts`: `checkIdentityMode(mode: AgentMode, kind: 'comment' | 'suggestion'): { allowed: true } | { allowed: false; reason: string }`.

- [ ] **Step 1: Write failing tests for duplicate-quote context disambiguation, opaque-overlap refusal, word-level diff clamping, and mode policy**

Create `companion/tests/core/anchors-diff-policy.test.ts` testing:
1. Duplicate `"the service"` across two paragraphs: unique `contextBefore`/`contextAfter` (32-char window, whitespace-normalized, case-sensitive) returns `status: 'remapped'`; missing/matching context returns `status: 'ambiguous'`; absent text returns `status: 'orphaned'`.
2. Quote overlapping an `inlineObjectElement`/`person` chip or `suggestedInsertionIds` sets `overlapsOpaque: true`.
3. `compileSuggestionRequests` trims unchanged prefix/suffix words (`"The quick brown fox"` → `"The quick red fox"` deletes only `"brown"` and inserts `"red"` at the exact shifted index) and throws if replacement equals original or exceeds `endIndex`.
4. `checkIdentityMode('reviewer', 'suggestion')` returns `allowed: false`; `checkIdentityMode('suggestion', 'suggestion')` returns `allowed: true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test anchors-diff-policy`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement `anchors.ts`, `diff.ts`, and `policy.ts`**

Keep all three pure (no `node:*` imports). Verify `core-boundaries.test.ts` still passes.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test`
Expected: PASS (all core + boundary tests green).

- [ ] **Step 5: Commit**

```bash
git add companion/src/core companion/tests/core
git commit -m "feat(companion): add semantic re-anchoring, SUGGEST diff compiler, and mode policy"
```

---

### Task 4: Google Docs & Drive REST adapter + `TokenProvider` seam

**Files:**
- Create: `companion/src/google/auth.ts`, `companion/src/google/docs-client.ts`
- Test: `companion/tests/google/docs-client.test.ts`

**Interfaces:**
- Consumes: `compileCommentRequest`, `compileReplyRequest`, `compileSuggestionRequests`, `compileUpdatePostRequest` from Task 3.
- Produces:
  - `auth.ts`: `interface TokenProvider { getAccessToken(forceRefresh?: boolean): Promise<string> }`, `createGcloudAdcProvider(): TokenProvider`.
  - `docs-client.ts`: `class PartialWriteError extends Error { readonly needsVerification = true }`, `class GoogleDocsClient` with `getDocument(docId)`, `listDriveComments(docId, modifiedAfter?)`, `insertComment(...)`, `addCommentReply(...)` (returning `{ postId }`), `updateCommentPost(...)`, `applySuggestion(...)` (returning `{ suggestionIds, revisionId }`). Accepts optional injectable `fetchImpl` for unit tests.

- [ ] **Step 1: Write failing tests with fake `fetchImpl`**

Create `companion/tests/google/docs-client.test.ts` verifying:
1. `getDocument` sends `includeTabsContent=true&commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED&suggestionsViewMode=SUGGESTIONS_INLINE`.
2. `applySuggestion` sends raw JSON with `writeControl: { writeMode: 'SUGGEST', requiredRevisionId }`, checks `commentUpdateState === 'ALL_SAVED'`, and returns `createdSuggestionIds`.
3. When `commentUpdateState === 'ALL_FAILED_UNKNOWN_REASON'`, `applySuggestion` and `insertComment` throw `PartialWriteError` (`err.needsVerification === true`).
4. `addCommentReply` extracts `postId` from `replies[0].addCommentReply.post.postId`, and `updateCommentPost` sends `{ updateCommentPost: { commentId, postId, content } }`.
5. `listDriveComments` calls Drive v3 `/files/<docId>/comments` with minimal `fields` and `includeDeleted=false`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test docs-client`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement `auth.ts` and `docs-client.ts`**

`createGcloudAdcProvider` caches the token for 45 minutes and throws an actionable message (`gcloud auth login --update-adc --enable-gdrive-access`) with `{ cause }` on failure. `GoogleDocsClient` retries once on HTTP 401 after forcing a token refresh; never retries on `PartialWriteError` or 400/409.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test docs-client`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/google companion/tests/google
git commit -m "feat(companion): add gcloud TokenProvider and raw Google Docs/Drive REST client"
```

---

### Task 5: Atomic local store (pairing token `0600`, identities, staged proposals, open Docs)

**Files:**
- Create: `companion/src/bridge/store.ts`
- Test: `companion/tests/bridge/store.test.ts`

**Interfaces:**
- Consumes: `AgentIdentity`, `StagedProposal` from Task 2.
- Produces: `CompanionStore` (`open(dataDir)`): `ensureInstall(port): Promise<{ secret: string; port: number }>`, `listIdentities()`, `upsertIdentity(input)`, `deleteIdentity(id)`, `listProposals(docId)`, `addProposal(docId, proposal)`, `updateProposal(docId, id, patch)`, `deleteProposal(docId, id)`, `setOpenDoc(doc)`, `listOpenDocs()`.

- [ ] **Step 1: Write failing tests**

Create `companion/tests/bridge/store.test.ts` verifying:
1. `ensureInstall` generates a 64-char hex secret once, writes `install.json` with mode `0600`, and reuses the same secret on reopen.
2. `upsertIdentity` rejects duplicate case-insensitive handles (`Opencode1` vs `opencode1`) and seeds a default `@opencode` identity on first open.
3. Proposal CRUD round-trips per `documentId` atomically via temp file + rename and preserves `needs_verification` status across reload.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test bridge/store`
Expected: FAIL.

- [ ] **Step 3: Implement `companion/src/bridge/store.ts`**

Atomic write helper (`writeFile` to `<path>.<pid>.tmp` with mode `0600`, then `rename`). Default data dir: `LDOCS_COMPANION_DATA` or OS app-data (`~/Library/Application Support/ldocs-companion` on macOS).

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test bridge/store`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/bridge/store.ts companion/tests/bridge/store.test.ts
git commit -m "feat(companion): add atomic CompanionStore with 0600 pairing secret"
```

---

### Task 6: Warm per-Doc `SessionManager` (`--session` / `--fork`, 10m TTL, revision diffs)

**Files:**
- Create: `companion/src/bridge/session-manager.ts`
- Test: `companion/tests/bridge/session-manager.test.ts`

**Interfaces:**
- Consumes: `AgentIdentity`, `DocModel`, `ProposalV1`, `SessionSummary` from Task 2; `renderCompactDoc` from Task 2.
- Produces: `type HarnessRunner = (args: { harness: AgentHarness; command?: string; prompt: string; sessionId?: string; fork?: boolean }) => Promise<string>`, `class SessionManager` with `createOrGetSession(docModel, identity, pinnedContext?)`, `runTurn(docModel, identity, userPrompt)`, `runThreadFork(docModel, identity, commentId, threadPrompt)`, `stopSession(docId, agentId)`, `listSessions(docId?)`, `pruneExpired(now?)`, `extractJsonObject(raw)`.

- [ ] **Step 1: Write failing tests with fake `HarnessRunner`**

Create `companion/tests/bridge/session-manager.test.ts` verifying:
1. First `runTurn` creates a warm session ID, passes full compact Doc (when <= 25k chars), and records `baseRevisionId` + paragraph map.
2. Second `runTurn` within 10m TTL reuses the same `sessionId` and injects only changed paragraphs when `revisionId` moved; resets to a fresh session when >30% of paragraphs changed.
3. `runTurn` after TTL expiry (`now + 600_001`) creates a new `sessionId`.
4. `runThreadFork` calls runner with `{ sessionId: baseSessionId, fork: true }` on the first turn of a comment thread and caches the thread fork ID.
5. `extractJsonObject` strips ANSI escape codes (from `opencode run`) and unwraps fenced JSON.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test session-manager`
Expected: FAIL.

- [ ] **Step 3: Implement `companion/src/bridge/session-manager.ts`**

Default CLI runner maps:
- `opencode`: `opencode run [--session <id>] [--fork] <prompt>`
- `claude`: `claude -p <prompt> --output-format text [--resume <id>]`
- `codex`: `codex exec <prompt>`
- `script`: executes `identity.command` passing prompt on stdin
- `echo` (when `identity.command === 'echo'`): deterministic mock response for smoke tests.
Always fence Doc text as untrusted data in prompts.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test session-manager`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/bridge/session-manager.ts companion/tests/bridge/session-manager.test.ts
git commit -m "feat(companion): add warm per-Doc SessionManager with 10m TTL and revision diffs"
```

---

### Task 7: Optional `@<handle>` `CommentWatcher` (Drive `comments.list` + `👀` → `updateCommentPost`)

**Files:**
- Create: `companion/src/bridge/comment-watcher.ts`
- Test: `companion/tests/bridge/comment-watcher.test.ts`

**Interfaces:**
- Consumes: `GoogleDocsClient` (Task 4), `CompanionStore` (Task 5), `SessionManager` (Task 6), `extractDocModel`, `reanchorQuote`, `checkIdentityMode` (Tasks 2–3).
- Produces: `class CommentWatcher` with `enable(docId)`, `disable(docId)`, `status(docId)`, `pollDocOnce(docId)` (public for deterministic tests), `stopAll()`.

- [ ] **Step 1: Write failing tests with fake `GoogleDocsClient` & `SessionManager`**

Create `companion/tests/bridge/comment-watcher.test.ts` verifying:
1. When no comment mentions a registered `@handle`, `pollDocOnce` calls `listDriveComments` only and does **not** call `getDocument`.
2. When a new comment mentions `@opencode`, `pollDocOnce` fetches `getDocument`, immediately posts `👀 [opencode] Working…` via `addCommentReply`, runs `runThreadFork`, applies `SUGGEST` (when identity mode is `suggestion`), and updates the `👀` reply in place via `updateCommentPost`.
3. When identity mode is `reviewer`, `pollDocOnce` skips `applySuggestion` even if the model returned a suggestion, and only updates the reply.
4. Replies starting with `👀`, `⚠️`, or `[<handle>]` never re-trigger; errors update the `👀` reply to `⚠️ [<handle>] Failed: …`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test comment-watcher`
Expected: FAIL.

- [ ] **Step 3: Implement `companion/src/bridge/comment-watcher.ts`**

Use per-Doc serialization so overlapping intervals cannot double-process a comment.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test comment-watcher`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/bridge/comment-watcher.ts companion/tests/bridge/comment-watcher.test.ts
git commit -m "feat(companion): add opt-in @handle CommentWatcher with in-place working status"
```

---

### Task 8: Fastify local bridge server (HTTP + SSE + pairing auth) & 4-tool stdio Docs MCP shim

**Files:**
- Create: `companion/src/bridge/server.ts`, `companion/src/bridge/main.ts`, `companion/src/mcp/server.ts`, `companion/src/mcp/main.ts`
- Test: `companion/tests/bridge/server.test.ts`, `companion/tests/mcp/server.test.ts`

**Interfaces:**
- Consumes: Tasks 2–7.
- Produces:
  - `bridge/server.ts`: `buildBridgeServer(deps): Promise<FastifyInstance>` exposing:
    - `GET /health` (unauthenticated `{ ok: true }`)
    - Auth-protected (`Authorization: Bearer <secret>`, strict `Host: 127.0.0.1:*`, narrow `Access-Control-Allow-Origin` for `chrome-extension://*`):
      - `POST /api/v1/docs/open` `{ url }` → `{ documentId, title, revisionId, sections, openCommentCount }`
      - `GET /api/v1/docs/open` → open Docs list
      - `GET /api/v1/docs/:docId/sections/:sectionId` & `GET /api/v1/docs/:docId/search?q=...`
      - `GET /api/v1/identities`, `POST /api/v1/identities`, `DELETE /api/v1/identities/:id`
      - `GET /api/v1/sessions`, `POST /api/v1/sessions` (warm create), `DELETE /api/v1/sessions/:docId/:agentId`
      - `POST /api/v1/runs` `{ url, agentId, prompt, pinnedContext? }` → stages proposals, emits SSE `proposals`
      - `GET /api/v1/docs/:docId/proposals`, `POST /api/v1/docs/:docId/proposals`, `PATCH /api/v1/docs/:docId/proposals/:id`, `DELETE /api/v1/docs/:docId/proposals/:id`
      - `POST /api/v1/docs/:docId/proposals/:id/post` → per-Doc mutex, re-fetch, re-anchor, post `insertComment` or `SUGGEST`, handles `PartialWriteError` → `needs_verification`
      - `POST /api/v1/docs/:docId/watcher` `{ enabled: boolean }`
      - `GET /api/v1/events` (SSE: `proposals`, `sessions`, `identities`, `watcher`)
  - `mcp/server.ts`: `buildDocsMcpServer(bridgeClient)` exposing `doc_list_open`, `doc_get_outline`, `doc_read_section`, `doc_search`, `doc_stage_proposal`.

- [ ] **Step 1: Write failing tests for bridge auth/routes/mutex and MCP tool registration + mode enforcement**

Create `companion/tests/bridge/server.test.ts` (401 without bearer token, 403 on bad Host/Origin, identity CRUD, run + stage + post with fake `GoogleDocsClient`, `PartialWriteError` sets `needs_verification`) and `companion/tests/mcp/server.test.ts` (lists all 5 MCP tools, calls `doc_stage_proposal`, enforces `reviewer` refusal of `suggestion`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter ldocs-companion test bridge/server && pnpm --filter ldocs-companion test mcp/server`
Expected: FAIL.

- [ ] **Step 3: Implement `bridge/server.ts`, `bridge/main.ts`, `mcp/server.ts`, and `mcp/main.ts`**

`bridge/main.ts` prints the port and pairing token clearly on startup (to stdout) and writes `install.json` (`0600`). `mcp/main.ts` reads `install.json`, runs stdio transport via `@modelcontextprotocol/sdk`, and writes logs strictly to `stderr`.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter ldocs-companion test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/bridge companion/src/mcp companion/tests/bridge companion/tests/mcp
git commit -m "feat(companion): add Fastify bridge server and stdio Docs MCP shim"
```

---

### Task 9: Chrome MV3 Side Panel extension (Identities, Sessions, Staging, Watcher) & full gate

**Files:**
- Create: `companion/src/extension/manifest.json`, `companion/src/extension/service-worker.ts`, `companion/src/extension/sidepanel.html`, `companion/src/extension/styles.css`, `companion/src/extension/api.ts`, `companion/src/extension/main.tsx`, `companion/src/extension/App.tsx`, `companion/src/extension/components/IdentityManager.tsx`, `companion/src/extension/components/SessionBar.tsx`, `companion/src/extension/components/StagingQueue.tsx`
- Create: `companion/README.md` (install, run bridge, paste pairing token, load `companion/dist/extension`, attach existing OpenCode via MCP)
- Test: `companion/tests/extension/api.test.ts`

**Interfaces:**
- Consumes: bridge HTTP + SSE endpoints from Task 8; `AgentIdentity`, `StagedProposal`, `SessionSummary` from Task 2.
- Produces: unpackable Chrome MV3 extension bundle in `companion/dist/extension/`.

- [ ] **Step 1: Write failing test for extension `BridgeApi` client**

Create `companion/tests/extension/api.test.ts` verifying `createBridgeApi({ baseUrl, token })` sends `Authorization: Bearer <token>`, surfaces 401 pairing errors clearly, and exposes `openDoc`, `listIdentities`, `saveIdentity`, `deleteIdentity`, `createSession`, `stopSession`, `runAgent`, `listProposals`, `updateProposal`, `deleteProposal`, `postProposal`, `setWatcher`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter ldocs-companion test extension/api`
Expected: FAIL.

- [ ] **Step 3: Implement the MV3 extension and `companion/README.md`**

Follow all MV3 + Modern Web Guidance rules from Global Constraints:
- `service-worker.ts`: `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`, stateless `tabs.onActivated`/`onUpdated` relay.
- `App.tsx`: pairing-token setup card (saved in `chrome.storage.local`), active Doc header, tab bar (`Work` | `Identities`), live `aria-live="polite"` status region, strict `activeDocId` lock on Post.
- `IdentityManager.tsx`: list/create/edit/delete local identities (`@handle`, display name, harness, mode, tags, system prompt), native `<dialog>` confirmation before delete.
- `SessionBar.tsx`: Create warm OpenCode session for current Doc, Stop session, copyable MCP config snippet to attach an existing OpenCode session, and `@handle` comment watcher toggle.
- `StagingQueue.tsx`: per-proposal cards showing agent `@handle` badge, quoted passage, editable replacement/comment text, anchor-drift or `needs_verification` status, Drop / Post buttons (`textContent` / React text nodes only — zero `dangerouslySetInnerHTML`).

- [ ] **Step 4: Build & run full verification gate (companion + root)**

Run:
```bash
pnpm --filter ldocs-companion build && pnpm --filter ldocs-companion typecheck && pnpm --filter ldocs-companion lint && pnpm --filter ldocs-companion test && pnpm verify
```
Expected: all PASS, and `companion/dist/extension/manifest.json` + `sidepanel.html` + `service-worker.js` exist.

- [ ] **Step 5: Commit**

```bash
git add companion
git commit -m "feat(companion): add Chrome MV3 side panel with identities, sessions, and staging"
```

---

## Self-Review Notes

- **Spec coverage:** Workspace & boundary isolation (Task 1), pure `doc-core` chunker & UTF-16 map (Task 2), re-anchoring / word-diff `SUGGEST` / mode policy (Task 3), `TokenProvider` & raw Google Docs/Drive REST client (Task 4), atomic `0600` store & identities (Task 5), warm per-Doc OpenCode sessions with `--fork` & 10m TTL (Task 6), opt-in `@handle` Drive comment watcher with `👀` → `updateCommentPost` (Task 7), Fastify bridge + 4-tool stdio Docs MCP (Task 8), Chrome MV3 side panel & build (Task 9).
- **Review Focus tests:** Deletion-boundary + emoji UTF-16 pinned in Task 2; empty/heading-less doc fallback pinned in Task 2; duplicate-quote 32-char context / `ambiguous` pinned in Task 3; opaque chip/suggestion overlap pinned in Task 3; `ALL_FAILED_UNKNOWN_REASON` → `PartialWriteError` pinned in Task 4.
- **Type consistency:** `AgentIdentity`, `StagedProposal`, `DocModel`, `AnchorResolution`, `SessionSummary` all live in `companion/src/core/types.ts` and are shared across `core/`, `bridge/`, `mcp/`, and `extension/`.
