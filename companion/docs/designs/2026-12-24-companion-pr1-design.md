# ldocs Companion — PR 1 Design (Local Companion, Identities & OpenCode Sessions)

* **Author:** andmatei
* **Date:** 2026-12-24
* **Status:** Draft — awaiting approval before implementation plan
* **Parent Brief:** `companion/concepts_brief.md`
* **Supersedes:** `companion/docs/designs/companion.md`

## Intent & Scope

PR 1 delivers a working, self-contained **local Google Docs agent companion** inside `companion/` (zero runtime coupling to the parked Lexical editor at root `src/`):

1. A **Chrome MV3 Side Panel** that sits beside any open Google Doc, manages multiple local agent identities (`@handle`, display name, harness, default mode, tags), connects or spawns per-Doc **OpenCode** sessions, and stages comments/suggestions privately before posting.
2. A **local loopback bridge** (`127.0.0.1`) holding `gcloud` ADC credentials, running the surgical Google Docs API v1 engine, managing warm per-Doc sessions with a 10-minute idle TTL, exposing a 4-tool read-only **Docs MCP server** for attaching existing OpenCode sessions, and optionally watching `@<handle>` comments with `👀 Working…` in-place updates.

PR 2 (remote agent catalog with tags, Sage/Magenta adapters, and confirmed Drive bot-allowlist sharing) builds directly on PR 1's agent registry and `AgentAdapter` seam without reworking the side panel or Docs engine.

## Approaches Considered

1. **Extension-owned Google OAuth (`chrome.identity`) first:** Zero local install for remote-only users, but blocked on MongoDB Google Workspace Admin allowlisting for the broad `documents` scope and still requires a local bridge for local `opencode` sessions.
2. **Extend `10gen/doc-reviews` directly:** Fastest for single-agent staged reviews, but centers on a standalone localhost dashboard rather than an in-Docs Chrome side panel with multi-agent identities, warm OpenCode sessions, and a PR 2 remote-agent catalog.
3. **Chrome MV3 Side Panel + local `gcloud` bridge with a `TokenProvider` seam (Selected):** Ships immediately inside MongoDB with zero Workspace OAuth approval wait, supports local `opencode` / `claude` / `codex` sessions and scripts on day 1, and keeps the extension UI + `AgentAdapter` + `TokenProvider` seams clean so PR 2 adds standalone remote agents (local Sage `ipa-skills`, then Magenta) without redesign.

## Architecture

```text
Google Docs Tab (docs.google.com/document/d/*)
       ▲  active tab URL (tabs permission)
       ▼
Chrome MV3 Side Panel (bundled UI; chrome.storage for drafts & identities)
  ├── Agent Identity Manager (local profiles; PR 2 adds remote entries + tags)
  ├── Session Bar (Create warm OpenCode session / Attach running session / Stop)
  ├── Prompt & Run panel + @handle watcher toggle
  └── Private Staging Queue (Comment & Suggestion diff cards: Edit / Drop / Post)
       │  HTTP + SSE (127.0.0.1:<port>, Host/Origin + pairing token)
       ▼
Local Companion Bridge (Node 24+, TypeScript, Fastify)
  ├── TokenProvider (PR 1: gcloud ADC; future: chrome.identity / OAuth)
  ├── doc-core (pure TS, zero Node/Chrome/Google I/O)
  │     ├── Tab -> Heading tree chunker (+ paragraph-window overflow + search)
  │     ├── Clean text <-> SUGGESTIONS_INLINE UTF-16 offset map
  │     ├── Semantic quote + 32-char prefix/suffix re-anchorer
  │     └── Word-level minimal diff -> Docs batchUpdate compiler
  ├── GoogleDocsClient (documents.get, batchUpdate, Drive comments.list)
  ├── SessionManager (warm per-Doc OpenCode --session / --fork, 10m TTL, rev diffs)
  ├── CommentWatcher (cheap comments.list poll on active Docs, 👀 -> updateCommentPost)
  └── Docs MCP Server (stdio shim for existing OpenCode/Claude/Codex sessions)
```

## Key Components & Contracts

### 1. Agent Identity & Registry (`identities.json`)
Stored locally under `<app-data>/ldocs-companion/identities.json` (`0600`) and editable from the side panel:

```ts
type AgentIdentity = {
  id: string;
  handle: string;                  // unique, case-insensitive, e.g. "opencode1", "reviewer"
  displayName: string;
  kind: 'local';                   // PR 2 extends union with 'remote'
  harness: 'opencode' | 'claude' | 'codex' | 'script';
  command?: string;                // optional custom script/model override
  mode: 'reviewer' | 'suggestion'; // reviewer = comments only; suggestion = comments + SUGGEST edits
  tags: string[];                  // e.g. ["writing", "apix", "clarity"]
  systemPrompt?: string;           // optional persona/lens instructions
  commentPrefix?: boolean;         // default false; if true, prefixes posted text with "[handle] "
};
```

* Local agents always post under the engineer's Google account (only when the engineer clicks Post, or when triggered via `@handle`).
* Every staged proposal records `agentId` + `handle` so multiple agents can run against the same Doc side by side and remain distinguishable in the panel.

### 2. Warm Per-Doc Sessions (`SessionManager`)
* Keyed by `(documentId, agentId)`:
  `{ sessionId, harness, baseRevisionId, lastParagraphMap, threadForks: Record<commentId, string>, expiresAt }`.
* **Create session from open Doc:** initializes a warm base session (`opencode run --session <id>`) seeded with the compact Doc (inlined when <= 25k chars; outline + MCP pointers when larger) and optional pinned upstream artifact links (approved PDs / closed `WRITING` tickets).
* **Thread isolation:** `@handle` comment threads fork from the Doc's base session (`opencode run --session <baseId> --fork`) so prompt caching stays warm without cross-thread bleed.
* **Revision drift:** before every turn on a warm session, compare current paragraphs to `lastParagraphMap` and prepend a compact diff of changed paragraphs (or reset the base session if >30% of paragraphs changed).
* **TTL:** 10-minute idle TTL (`LDOCS_COMPANION_SESSION_TTL_MS`, default `600000`). Expired sessions are dropped cleanly; the next run starts fresh.
* **Attach existing session:** any already-running OpenCode/Claude/Codex session connects via the thin stdio Docs MCP shim (`ldocs-companion-mcp`) and appears as a connected session in the panel.

### 3. Docs Engine & Indexing (`doc-core` + `GoogleDocsClient`)
* **On-demand fetch** keyed by `revisionId` (`includeTabsContent=true&commentsViewMode=COMMENTS_VIEW_MODE_INCLUDED&suggestionsViewMode=SUGGESTIONS_INLINE`). No continuous full-doc poller.
* **Chunking:** `Tab -> Heading tree (H1–H6)` with paragraph-window splitting (~5,000 chars) when a section lacks headings or exceeds the cap, plus deterministic substring/regex `search_doc`.
* **Semantic anchors only (`ProposalV1`):** agents emit `{ kind: 'comment' | 'suggestion', tabId?, quote, contextBefore?, contextAfter?, body, replace? }` — never raw UTF-16 offsets.
* **Post-time write safety:** serialized per-Doc queue; re-fetch latest revision; re-anchor by exact quote then 32-char prefix/suffix context (`exact | remapped | ambiguous | orphaned`); reject or downgrade edits overlapping smart chips, mentions, or open suggestions to anchored comments; send word-level diffs with `writeControl: { writeMode: 'SUGGEST', requiredRevisionId }`; verify `commentUpdateState === 'ALL_SAVED'` and non-empty `createdSuggestionIds`; never auto-retry ambiguous timeouts (`needs_verification` state).

### 4. Thin Docs MCP Server (4 tools, for attaching existing local sessions)
* `doc_list_open()` — returns open Google Docs currently bound to the side panel.
* `doc_get_outline(docId)` — returns tab tree, heading sections, revisionId, and open comment count.
* `doc_read_section(docId, sectionId)` / `doc_search(docId, query)` — reads only needed slices without raw Docs JSON.
* `doc_stage_proposal(docId, proposal)` — pushes a comment or suggestion card straight into the side panel's private staging queue (enforces the agent's `mode`: `reviewer` rejects `suggestion` proposals).

### 5. Optional `@<handle>` Comment Watcher
* Off by default per Doc; toggleable in the side panel.
* Polls Drive `comments.list` (lightweight metadata check, not full `documents.get`) every 5s **only** for Docs with watcher enabled.
* On a new comment/reply mentioning `@<handle>` matching a registered local identity: immediately replies `👀 [<handle>] Working…`, runs the forked session, posts the `writeMode: SUGGEST` edit if applicable, and updates the `👀` reply in place via `updateCommentPost`.

### 6. Chrome MV3 Side Panel & Security
* **MV3 compliance:** `manifest_version: 3`, `permissions: ["sidePanel", "tabs", "storage"]`, `host_permissions: ["https://docs.google.com/*", "http://127.0.0.1/*"]`, `openPanelOnActionClick: true` (no `default_popup`), thin stateless service worker relaying tab activation/URL updates, panel owns SSE stream while open and keys all state by `documentId`.
* **Bridge security:** binds `127.0.0.1` only; validates `Host` and `Origin`; requires an out-of-band pairing bearer token (printed by bridge on startup / stored in `install.json` `0600`, pasted once into extension settings and saved in `chrome.storage.local` — never handed out over an unauthenticated HTTP route).
* **UI & web platform:** `textContent`-only rendering (no `innerHTML` for untrusted agent text), MV3 `extension_pages` CSP (`script-src 'self'`), native `<dialog>` for destructive confirmations (delete identity, clear staged items), `color-scheme: light dark` + `light-dark()`, container queries for narrow side-panel widths, accessible form labels, and `aria-live="polite"` status region.
* **Prompt injection guard:** document text is explicitly fenced as untrusted data in prompts; local review runs default to read-only/restricted tool instructions where the harness supports it.

## Workspace Layout (PR 1)

```text
companion/
├── package.json                 # pnpm workspace member (isolated from root Lexical src/)
├── tsconfig.json
├── vite.config.ts               # builds MV3 extension bundle -> companion/dist/extension
├── src/
│   ├── core/                    # pure TS: doc-core chunker, offset map, anchors, diff, policy
│   ├── google/                  # TokenProvider (gcloud ADC), GoogleDocsClient, Drive comments poll
│   ├── bridge/                  # Fastify loopback server, SSE, SessionManager, CommentWatcher, store
│   ├── mcp/                     # stdio Docs MCP shim (4 tools)
│   └── extension/               # MV3 manifest, service-worker, React side panel UI
└── tests/                       # unit tests for core/anchors/diff/policy/sessions/routes + E2E
```

Throwaway prototypes in `companion/spikes/` will be retired once PR 1 starts.

## What Is Left to PR 2 (Explicitly Out of PR 1)
* Remote agent registry entries (`kind: 'remote'`, endpoint URL, protocol adapter `generic-http | sage-mastra | magenta`, tags catalog view).
* Confirmed Drive bot-allowlist sharing (`drive.permissions.create`, Reader default + snapshot fallback).
* Standalone `chrome.identity` OAuth `TokenProvider`.
* Pinned upstream artifact auto-fetching from Jira/Drive (PR 1 accepts manual pinned links/notes per Doc).
