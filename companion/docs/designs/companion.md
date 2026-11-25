# ldocs Companion

*   **Author:** andmatei
*   **Status:** Draft
*   **Date:** 2026-11-22

--------------------------------------------------------------------------------

## Overview

The ldocs Companion is a local application that lets coding agents work on a
Google Doc under the engineer's control. The engineer keeps working in Google
Docs. The companion runs beside it, holds the Google credentials, keeps a
complete local copy of the document, and connects local CLI agents to that copy
through one of three permission modes: author, suggestion, or reviewer.

The Google Doc is the single source of truth. The companion does not render or
edit the document itself; Google does. The companion's job is to give agents a
local mirror of the document, gate what they may do to it, and keep private
comment threads local until a later release publishes them.

The companion is built in the existing `ldocs` repository under `companion/`.
That decision supersedes an earlier recorded decision (in `goals/`) that the
application would live in a new standalone repository. The repository root holds
the **parked own-format editor**: a shelved, non-shipping document editor at
`src/` that shares no runtime with the companion and is not modified by this
work. The companion's agent permission core has no Google or Chrome imports, and
Google Docs is its first document host.

## The Problem

Engineers already use coding agents to help write and review documents, but the
documents their teams use live in Google Docs. An agent can reach a Google Doc
only through a limited read/write API. That API has three limitations:

1.  The agent has no local mirror of the document. It can read a range on
    request, but it cannot see the document's structure — nested tabs, headings,
    lists, tables — without asking for each piece, and it cannot reach a passage
    it has not asked for.
2.  There is no permission boundary. An agent either commits a change or leaves a
    comment every collaborator can see. There is no way to let an agent propose a
    change that a human must approve before it lands.
3.  There is no record of which agent did what. When several agents work on one
    document, Google's revision history shows only the engineer's identity.

### The current workaround

Engineers bridge the gap today with a home-grown stack:

*   The `google-docs` skill (`apix-skills/skills/google-docs`) reads, edits,
    audits, and comments on Docs through the Docs and Drive REST APIs.
*   The `doc-workspace` skill (`apix-skills/skills/doc-workspace`) keeps a
    hand-maintained local `working.md` beside a `facts.md`.
*   `gdocs-mcp` (`bin/gdocs-mcp`) is a local Model Context Protocol (MCP) server
    that links a Doc and pulls or pushes a Markdown copy of it.

The workaround has three costs:

*   **Token cost (to be measured).** Every read and write travels through the
    model's context: the document is re-materialized as text on each call, so the
    same content is paid for repeatedly. How much of that cost comes from the
    `gdocs-mcp` calls themselves, from ingesting the document at all, or from the
    agent constructing large write payloads is not yet known. The companion is
    expected to reduce it by taking that work off the agent, but the reduction
    must be demonstrated rather than assumed.
*   **Manual, stale copies.** The local copy is produced and refreshed by hand. It
    goes stale when the Doc is edited, and nothing detects the drift.
*   **Flattened structure.** Markdown cannot carry nested tabs, a heading
    hierarchy, tables, or comment anchors, so structure is lost on the way in and
    reconstructed by guesswork on the way out.

The companion closes these gaps: a full local mirror gives the agent the whole
document, structured references keep its hierarchy intact, three permission modes
gate what the agent may do, and a local audit log records agent-level attribution
that Google cannot.

## Goals

*   An engineer can pair a Google Doc with the companion and get a complete local
    mirror of it, including nested tabs, headings, paragraphs, lists, tables,
    inline formatting, links, and images.
*   An agent in reviewer mode can read the whole mirrored document and create
    private comment threads that the engineer sees immediately and other
    collaborators never see.
*   An agent in suggestion mode can propose text and structural edits that appear
    in Google Docs as native suggestions, and cannot commit them.
*   An agent in author mode can apply direct edits to the document, including
    creating tabs and named ranges that suggestion mode rejects.
*   Every agent write is checked against the current Google revision before
    execution using `writeControl.requiredRevisionId`, so a stale write is
    rejected rather than silently rebased.
*   Every agent action is recorded in a local audit log with the agent's handle,
    the mode in effect, and a timestamp.
*   The daemon never transmits the Google credential to an agent process. (The
    engineer and the agents share one OS user, so this is a policy boundary, not
    a sandbox; see Risks.)

## Non-Goals

*   A local document editor or a replica of Google Docs. Google renders the
    document.
*   Per-agent Google accounts. All agent work is attributed to the engineer.
*   Writing comments to Google Docs. Google does not render Drive-API comments
    anchored to Docs content, so publishing and replying need a live proof before
    they ship.
*   Embedded agent chat, or attachment to an agent session the companion did not
    start.
*   Real-time multi-user collaboration inside the companion.
*   Automatic background polling of Google in the first release.
*   A document provider other than Google Docs. The reference model is
    Google-shaped for now.
*   Semantic or vector search over the document. The mirror supports structural
    reads and references; similarity search is added only if the comparison shows
    a need.

## Open Questions

*   **Mirror refresh policy**: whether a read may be served past a staleness bound.
*   **Distribution**: how the daemon and the later Chrome side panel are
    installed and updated.
*   **Benchmark definition**: the exact task set and the token attribution method,
    if the one-off comparison becomes a maintained harness.

## Decisions

*   **Approach**: Google-canonical — the Doc is the source of truth; the companion
    does not become a second editor.
*   **Agent reads**: a full local mirror, not a task-scoped projection.
*   **Structure**: the document's own tabs, heading levels, and UTF-16 ranges
    provide hierarchy and references. No separate section model.
*   **Modes**: author (`writeMode: EDIT`), suggestion (`writeMode: SUGGEST`), and
    reviewer (comments only). Granted per agent per document. Default mode:
    Reviewer.
*   **Comments**: private and local in v1. Writing to Google is deferred.
*   **Tasking**: from the companion panel, through a queue the agent drains. Not
    from Google comments.
*   **Attribution**: all agent work is attributed to the engineer. Agent identity
    is local-only.
*   **Enforcement**: the daemon holds the token and applies the mode. Agents never
    receive the token.
*   **Repository**: the companion lives in the `ldocs` repository under
    `companion/`; the own-format editor is parked.
*   **Transport**: a localhost page first, with the Chrome side panel as a later
    shell. This reverses the earlier recommendation of native messaging first;
    see Alternatives.

## Critical User Journeys (CUJs)

### CUJ 1: Review a Doc with an agent

*   **Given**: the companion daemon is running, a Google Doc is paired, and a CLI
    agent is connected in Reviewer mode.
*   **When**: the engineer queues a review task for the agent in the panel, and
    the agent drains the queue.
*   **Then**: the agent reads the section from the local mirror and creates
    private comments; the engineer sees them immediately in the panel; no
    collaborator sees them; nothing is written to the Doc.

### CUJ 2: Propose a change a human must approve

*   **Given**: an agent is connected in Suggestion mode and the Doc is paired.
*   **When**: the agent submits a replacement for a paragraph.
*   **Then**: the change appears in Google Docs as a native suggestion attributed
    to the engineer; the agent cannot commit it; the engineer accepts or rejects
    it in Google Docs.

### CUJ 3: Let a trusted agent edit directly

*   **Given**: an agent is in Author mode.
*   **When**: the agent submits an operation that creates a new tab and inserts
    text into it.
*   **Then**: the daemon fetches the current revision, re-anchors the reference
    against it, applies the operation with `writeMode: EDIT` and
    `requiredRevisionId` set to that revision, and records the action in the audit
    log with the agent's handle. If the revision moved, the write is rejected.

## Technical Plan (Architecture)

The companion is a local daemon with three clients: the Google Docs API it drives,
the engineer's UI, and the agents. The Google Doc stays canonical. The daemon owns
the credentials, the mirror, the permission modes, and the audit log.

```text
┌───────────────────────────────────────────────────────────────────────┐
│ Engineer's machine                                                    │
│                                                                       │
│  Google Docs tab ─────────► docs.google.com  (canonical document)     │
│        ▲                                                              │
│        │ Google renders and edits it                                  │
│                                                                       │
│  Companion panel ────► companion daemon  (loopback, per-install       │
│        │  HTTP + SSE     secret)                                      │
│        │                 ├── google adapter ──► Docs API              │
│        │                 ├── mirror store                             │
│        │                 ├── agent core  (no Google imports)          │
│        │                 ├── audit log                                │
│        │                 └── task queue                               │
│        │                          ▲                                   │
│        │                          │ stdio MCP shim                    │
│  CLI agents ──────────────────────┘                                   │
│   codex1 · claude2 · …                                                │
└───────────────────────────────────────────────────────────────────────┘
```

### Prior art and what is new

`/Users/andrei.matei/projects/goals/local-google-docs-agent/architecture.md`
already specifies the parts this companion shares with any Google-Docs-backed
local tool: the document bundle layout and its per-file schema versions, the
review anchor model (`snapshotHash`, `tabId`, structural path, UTF-16 range,
`attached | remapped | orphaned`), the manual content refresh model with no
background poller, the local HTTP and server-sent-events (SSE) route list, the MCP
resource URIs and tool names, and the `CredentialProvider` boundary backed by
gcloud Application Default Credentials (ADC).

This design adopts those and specifies only the delta:

*   the three permission modes and their grant model;
*   the constrained operation model and the write path;
*   native suggestions as the suggestion-mode mechanism;
*   the local audit log and agent attribution;
*   the mirror staleness signal;
*   the companion-only persisted files (`agents.json`, `audit.ndjson`,
    `install.json`), which the prior document does not define.

For everything else — full per-file schemas, HTTP request and response bodies,
and MCP tool output and error schemas — follow the prior architecture's protocol
conventions. This document gives bodies only for the delta routes and fields only
for the companion-only files.

### Components

1.  **Companion daemon.** A loopback Node process that holds the Google
    credentials, serves the UI, hosts the agent application service, and enforces
    the permission modes. It binds to `127.0.0.1`, validates `Host` and `Origin`,
    and protects mutating routes with a per-install secret. Its one-port Fastify
    and Vite shell replicates the parked editor's setup rather than importing it,
    so the two products stay uncoupled.
2.  **Mirror store.** An app-managed directory holding the raw Google document
    response, the private local threads, the agent registry, and the audit log.
    The mirror store validates writes, writes them to a temporary file, and
    atomically renames the file.
3.  **Google adapter.** The Docs client (`documents.get`,
    `documents.batchUpdate`) and the converters between Google structures and the
    companion's reference model.
4.  **Agent core.** Agents, handles, grants, tasks, and audit events. It has no
    Google imports and reaches the document only through the document-host
    interface. The core invariant covers imports, not vocabulary: the reference
    and operation model is intentionally Google-shaped for now. The interface
    earns its place as a test seam, and it is also the extension point a later
    local document host would implement.
5.  **Agent transport.** A stdio MCP shim, launched by the agent, that
    authenticates to the daemon and exposes the resources and tools. The daemon
    owns the application service; the shim is only a transport. Work reaches an
    agent through a task queue the agent drains, because a stdio MCP server
    answers calls rather than pushing them.
6.  **Companion panel.** The engineer's UI: the paired document, connected agents
    and handles, each agent's mode, agent activity, the task queue, private
    threads, and pause or disconnect. It does not render the document; Google
    does.
7.  **Audit log.** An append-only NDJSON (newline-delimited JSON) record of every
    agent action: handle, mode in effect, operation, target reference, outcome,
    and timestamp. This is the only place agent-level attribution exists, because
    Google records the engineer.

### Document mirror

```text
<app-data>/ldocs-companion/
├── install.json                       # per-install secret, daemon port
└── documents/<documentId>/
    ├── manifest.json                  # schema version, title, URL, revision, refreshedAt
    ├── content/google-document.json   # latest documents.get(includeTabsContent=true)
    ├── comments/local-threads.json    # private threads, never sent to Google
    ├── agents.json                    # registered agents, handles, modes
    └── audit.ndjson                   # one record per agent action, rotated at a size bound
```

The mirror store derives the tab tree, heading outline, and reference index in
memory from `google-document.json` at load. They are not persisted, so there is
no second document model to keep in sync.

A **reference** is `{ tabId, structuralPath, startIndex, endIndex, quotedText,
prefix, suffix, status }`. `structuralPath` is an array of child indices from the
tab root to the containing paragraph or table element. `status` is
`"attached" | "remapped" | "orphaned"`; it is meaningful only on a reference used
as an anchor, and is omitted on an edit target. This `Reference` replaces the
prior document's `ReviewAnchor`; the prior `snapshotHash` is dropped because
re-anchoring uses quoted text plus context.

Google's UTF-16 ranges are revision-bound: they shift when the document changes.
After a refresh, the mirror store re-anchors a reference by quoted text plus
surrounding context and marks it `orphaned` when the match is absent or ambiguous.
The same algorithm serves comment anchors and edit targets.

**Staleness.** `manifest.json` carries `refreshedAt`. The daemon surfaces it in
the panel and on every MCP read, so an agent always knows how old the mirror is.
There is no background poller. Content refresh is an engineer action in the panel.

### Permission modes

A mode is granted per agent per document, stored in `agents.json`, and set by the
engineer in the panel. The default mode is Reviewer. The full action matrix is in
the Interfaces section.

| Mode | Google write path | Tool surface | Committing |
| --- | --- | --- | --- |
| Author | `writeMode: EDIT` | read, private comment, edit (including tabs and named ranges) | lands immediately |
| Suggestion | `writeMode: SUGGEST` | read, private comment, edit-as-suggestion | the engineer accepts in Google Docs |
| Reviewer | none | read, private comment | not applicable |

Suggestion mode rejects tab creation, named ranges, header and footer changes, and
the style updates Google's SUGGEST write mode does not support (`documentFormat`,
`useEvenPageHeaderFooter`, `useFirstPageHeaderFooter`, and table-column
properties). The daemon pre-validates against the matrix and returns a structured
rejection rather than a raw API error.

### Request flows

**Task.** The engineer queues a task for a connected agent in the panel. The
daemon writes it to the per-document task queue. The agent drains the queue
through the `list_tasks` tool (or a blocking `next_task`) and acknowledges each
task when it starts work. There is no comment-triggered routing and no Google
poller.

Tasking is the one subsystem that does not close a gap in The Problem. It is in v1
because the panel is where the engineer assigns work to an agent, and it is a
queue the agent drains.

**Read.** The agent reads through MCP resources: the document, its tabs, a tab's
content, the outline, and the private threads. Each read carries the mirror's
`refreshedAt`. Reads are slices, but every slice is available, and none is hidden.

**Write.**

1.  The agent submits a constrained operation against a reference, not a raw
    `batchUpdate` payload.
2.  The daemon checks the agent's mode against the action matrix. A Reviewer write,
    or a Suggestion-mode operation Google rejects, is refused with a structured
    error.
3.  The daemon fetches the current document revision and re-anchors the reference
    against it.
4.  The daemon builds the Google request with `writeControl.requiredRevisionId`
    set to that revision and `writeMode` set from the tool intent.
5.  The daemon requires `commentUpdateState` to be `ALL_SAVED` only when the batch
    includes a comment or suggestion request, and accepts `NO_UPDATES_REQUESTED`
    for a pure edit. For a SUGGEST batch it also requires a non-empty
    `createdSuggestionIds`. If content commits but the comment or suggestion does
    not, the task fails and the daemon records the partial state in the audit log.
6.  For a structural author-mode edit (tab or named-range creation), the daemon
    re-reads the affected range and verifies the result. For a plain text edit it
    trusts `requiredRevisionId` and the response, and does not re-read.

A per-document mutex serializes writes and refreshes from concurrent agents, so a
refresh cannot race a write's re-anchor step.

### Credential boundary

The daemon holds the Google token and makes every Google call. The engineer and
the agents run as the same OS user, so the per-install secret and the ADC file are
readable by an agent process. The mode route is protected by that same secret, so
the mode gate defends against a misbehaving or confused agent, not against a
hostile process on the same machine; that residual risk is recorded in Risks. The
daemon never transmits the token to an agent.

### Token comparison

The token claim is a hypothesis, not a Goal. When the mirror and modes work, run a
one-off manual comparison: take a fixed set of document tasks, run each once
through the current `gdocs-mcp` stack and once through the companion, and record
input and output tokens per run, attributed to tool definitions, document
ingestion, repeated reads, and write-payload construction. Write the result as a
short report. Do not build a maintained two-stack harness until the comparison
shows a reduction worth protecting.

### Transport

The first release ships the daemon and a localhost UI page. The Chrome extension
side panel is a thin shell added next: it opens the localhost UI in the side panel
and passes the active Doc URL. It talks to the daemon over authenticated loopback
HTTP, so no native-messaging host is required. This reverses the earlier
recommendation of native messaging first; the reasoning is in Alternatives.

### Repository layout

`companion/` is a pnpm workspace member; the parked editor stays at the
repository root.

```text
ldocs/
├── src/                     # parked own-format editor (unchanged)
├── companion/
│   ├── package.json
│   ├── index.html           # panel entry; Vite root is companion/
│   ├── src/
│   │   ├── core/            # agents, modes, tasks, audit (no Google imports)
│   │   ├── google/          # Docs client and converters
│   │   ├── mirror/          # bundle store, reference index, anchors
│   │   ├── daemon/          # loopback HTTP and SSE, task queue
│   │   ├── mcp/             # stdio MCP shim
│   │   └── ui/              # companion panel (React)
│   └── tests/
└── pnpm-workspace.yaml      # adds companion as a workspace member
```

## Interfaces

These are the delta contracts. For the shared route list, MCP URIs, bundle
schemas, anchor algorithm, and credential boundary, follow
`/Users/andrei.matei/projects/goals/local-google-docs-agent/architecture.md`.

### Types

```ts
type Reference = {
  tabId: string;
  structuralPath: number[];
  startIndex: number;   // UTF-16, tab-scoped
  endIndex: number;
  quotedText: string;
  prefix: string;
  suffix: string;
  status?: "attached" | "remapped" | "orphaned";  // anchors only
};

type Mark = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  fontFamily?: string;
  fontSize?: number;
  foregroundColor?: string;
  backgroundColor?: string;
  link?: string;
};

// match-previous: copy the marks of the text before the target.
// match-next: copy the marks of the text after the target.
// namedStyle: apply a Google named style such as HEADING_1.
// marks: apply the given marks.
type FormattingPolicy =
  | "match-previous"
  | "match-next"
  | { namedStyle: string }
  | { marks: Mark[] };
```

### Operations

```ts
type Operation =
  | { kind: "insert"; at: Reference; text: string; formatting?: FormattingPolicy }
  | { kind: "delete"; range: Reference }
  | { kind: "replace"; range: Reference; text: string; formatting?: FormattingPolicy }
  | { kind: "format"; range: Reference; marks: Mark[] }
  | { kind: "create-tab"; title: string; parentTabId?: string }
  | { kind: "create-named-range"; name: string; range: Reference };
```

Validation rules, enforced before any Google call:

*   `startIndex < endIndex` for every range.
*   `text` is non-empty for `insert` and `replace`.
*   `marks` is non-empty for `format`.
*   `title` is non-empty for `create-tab`.
*   `name` is non-empty for `create-named-range`.

### Actions and the mode matrix

```ts
type Action =
  | { kind: "operation"; operation: Operation }
  | { kind: "comment" }
  | { kind: "reply" }
  | { kind: "resolve" };

function checkGrant(mode: Mode, action: Action):
  | { allowed: true }
  | { error: "mode-refused"; mode: Mode; action: Action };
```

| Action | Reviewer | Suggestion | Author |
| --- | --- | --- | --- |
| `insert` | refused | allowed | allowed |
| `delete` | refused | allowed | allowed |
| `replace` | refused | allowed | allowed |
| `format` | refused | allowed (except Google-unsupported styles) | allowed |
| `create-tab` | refused | refused (unsupported by SUGGEST) | allowed |
| `create-named-range` | refused | refused (unsupported by SUGGEST) | allowed |
| `comment` | allowed | allowed | allowed |
| `reply` | allowed | allowed | allowed |
| `resolve` | allowed | allowed | allowed |

A refused action returns `{ error: "mode-refused", mode, action }`.

### Document host

```ts
type ReadResult = {
  text: string;
  reference: Reference;
  revision: string;
  refreshedAt: string;
};

type ApplyResult = {
  ok: boolean;
  revisionId: string;
  commentUpdateState: "NO_UPDATES_REQUESTED" | "ALL_SAVED" | "ALL_FAILED_UNKNOWN_REASON";
  suggestionResponses: { createdSuggestionIds: string[]; deletedSuggestionIds: string[] }[];
};

interface DocumentHost {
  revision(): Promise<string>;                 // rejects on auth failure
  read(reference: Reference): Promise<ReadResult>;
  applyOperation(
    operation: Operation,
    writeMode: "EDIT" | "SUGGEST",
    requiredRevisionId: string,
  ): Promise<ApplyResult>;                     // rejects on a stale revision or a transport error
}
```

`GoogleDocsHost` implements this on the Docs client; a fake host implements it for
tests. Private threads do not go through the host; the daemon's thread store owns
them.

### Persisted schemas

```ts
// install.json
type Install = { schemaVersion: 1; secret: string; port: number };

// documents/<id>/manifest.json
type Manifest = {
  schemaVersion: 1;
  documentId: string;
  title: string;
  url: string;
  revision: string;
  refreshedAt: string;
};

// documents/<id>/agents.json
type AgentRegistry = {
  schemaVersion: 1;
  agents: {
    id: string;
    handle: string;          // case-insensitive, unique
    displayName: string;
    status: "online" | "offline";
    mode: "reviewer" | "suggestion" | "author";
  }[];
};

// documents/<id>/audit.ndjson, one JSON object per line
type AuditRecord = {
  at: string;                // ISO 8601
  agentId: string;
  handle: string;
  mode: "reviewer" | "suggestion" | "author";
  action: string;
  reference: Reference | null;
  outcome: "applied" | "refused" | "failed";
  detail?: string;
};
```

The audit log rotates when it reaches `auditMaxBytes` (default 10485760, 10 MiB).

### Agent identity

An agent is identified by its `agentId` plus the per-install secret; there is no
separate session token. The shim registers its handle on first connect (the handle
comes from the `LDOCS_COMPANION_AGENT` environment variable). The engineer
approves the agent and sets its mode in the panel. `agentId` is assigned by the
daemon and stored by the shim beside its configuration.

### HTTP routes

The document, tab, thread, and event routes are the ones defined in
`/Users/andrei.matei/projects/goals/local-google-docs-agent/architecture.md`. The
companion adds:

| Method | Path | Auth | Request | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/agents` | secret | — | `AgentRegistry["agents"]` |
| `POST` | `/api/v1/agents/:agentId/mode` | secret | `{ mode: Mode }` | `{ agentId, mode }` |
| `POST` | `/api/v1/agents/:agentId/pause` | secret | — | `{ agentId, status }` |
| `GET` | `/api/v1/documents/:id/tasks` | secret | — | `Task[]` |
| `POST` | `/api/v1/documents/:id/tasks` | secret | `{ agentId, prompt }` | `Task` |

All return `400` on a schema violation, `401` without the secret, and `409` on a
stale-revision conflict.

### MCP resources and tools

Resources use the prior architecture's scheme: `gdoc://{documentId}`,
`gdoc://{documentId}/tabs`, `gdoc://{documentId}/tabs/{tabId}`,
`gdoc://{documentId}/outline`, and `gdoc://{documentId}/threads`. Every read
carries `refreshedAt`.

| Tool | Input | Result |
| --- | --- | --- |
| `list_tasks` | — | `Task[]` |
| `next_task` | — | `Task \| null` (blocks until one is queued) |
| `ack_task` | `{ taskId }` | `{ taskId, state }` |
| `create_private_comment` | `{ anchor?: Reference, body }` | `{ threadId }` |
| `reply_to_thread` | `{ threadId, body }` | `{ threadId, messageId }` |
| `resolve_thread` | `{ threadId }` | `{ threadId, state }` |
| `propose_edit` | `{ operation: Operation }` | `ApplyResult` (writeMode SUGGEST) |
| `apply_edit` | `{ operation: Operation }` | `ApplyResult` (writeMode EDIT) |

A tool call the agent's mode refuses returns `{ error: "mode-refused", mode, action }`.
`threadId` identifies a private local thread. `Task` is
`{ id, agentId, prompt, state }` with `state` in
`"queued" | "started" | "done" | "failed"`.

## Alternatives Considered

### Alternative A: Local-canonical replica

The companion owns the document model, renders the document itself, and syncs to
Google. The engineer can work offline.

*   **Pros**: Works offline. Independent of Google's rendering.
*   **Cons**: Rebuilds Google Docs; the renderer and the sync engine are the
    largest components to build and maintain. Google's native suggestions and
    comments have no local equivalent, so the three modes would be emulated and
    then translated. Google exposes no CRDT (conflict-free replicated data type)
    or operational transform, so concurrent edits produce manual conflicts.
*   **Reason for Rejection**: It defers the largest work — the renderer and the
    sync engine — without removing it, and it loses the native primitives the
    three modes depend on. The `DocumentHost` seam keeps it reachable later.

### Alternative B: Local viewer over the mirror

A local window renders the mirrored document for reading and review, while editing
stays in Google.

*   **Pros**: A local surface with no fidelity risk, because it is a viewer.
*   **Cons**: Adds a renderer and a second place to look at the same document.
*   **Reason for Rejection**: Not needed while Google renders the document in the
    engineer's browser. It is the natural first step toward Alternative A if a
    local surface is ever wanted.

### Alternative C: Task-scoped projection instead of a full mirror

The daemon sends the agent only the context for the current task and lets it pull
more on demand.

*   **Pros**: Smaller context per call. No staleness to manage.
*   **Cons**: The daemon must guess what is enough; a missing fragment produces a
    wrong answer with no signal. Large documents still exceed the context window.
*   **Reason for Rejection**: A full mirror is simpler, because the agent can
    always request more. The mirror also supports offline reads later.

### Alternative D: Per-agent Google accounts

Each agent authenticates as its own Google identity, so its suggestions and
comments are attributed to it.

*   **Pros**: Auditable in Google's own history.
*   **Cons**: Onboarding and sharing per agent. Agent work becomes visible to
    every collaborator, which is the opposite of the private-by-default goal.
*   **Reason for Rejection**: The engineer is accountable for the document, so
    work is attributed to them. Agent-level attribution is kept locally in the
    audit log instead.

### Alternative E: Native-messaging extension first

Ship the Chrome side panel and an installed native-messaging host as the first
transport.

*   **Pros**: The panel sits beside the Doc and can read the active tab.
*   **Cons**: Native-messaging registration is per-OS install friction on the
    critical path, and the panel cannot be built or tested before the daemon
    exists.
*   **Reason for Rejection**: The daemon and a localhost page carry the whole
    product. The extension is a shell that is cheaper to add once the core works,
    and authenticated loopback HTTP removes the need for a native host. This
    reverses the earlier interview recommendation of "native messaging now",
    because that recommendation assumed the extension was the product rather than
    a shell over a daemon that must exist first.

### Alternative F: Reuse `bin/gdocs-mcp` as the Google and MCP layer

Seed the Google adapter and MCP shim from the existing in-repo prototype rather
than writing them fresh.

*   **Pros**: `bin/gdocs-mcp` already has a working `auth.ts` (OAuth2-interactive
    and service-account JSON), a Drive v3 client with comment operations, the
    `googleapis` and MCP SDK wiring, and vitest coverage.
*   **Cons**: Its `drive.ts` performs whole-document `files.update` replacement,
    which detaches comment anchors — the exact thing this design's
    comment-preservation needs. Its credential mechanism is also not gcloud ADC.
*   **Reason for Rejection**: Partial reuse only. Use `auth.ts` as a structural
    reference for the OAuth and service-account path; the ADC adapter is new work.
    Reject the whole-document replacement model. This is a reuse decision rather
    than a full alternative.

### Alternative G: Extend Plannotator

Build on Plannotator's local review server and UI instead of a new companion.

*   **Pros**: Reuses an existing review UI, CLI rendezvous, and anchor handling. A
    prior goal (`goals/local-agent-doc-workbench`) already specifies a Google
    provider, durable threads, anchors, private and public visibility, and review
    rounds on top of it.
*   **Cons**: Plannotator's canonical documents are local Markdown files. Its
    document model does not match Google's tab tree, and it has no suggestion
    mode, so the core document model would have to be replaced.
*   **Reason for Rejection**: The mismatch is in the core document model, so reuse
    would be limited to the UI layer, while the Google-specific work — modes,
    suggestions, the reference model — would still be new.

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security and privacy

*   **Credential handling**: the daemon holds the Google token and makes every
    Google call. It never transmits the token to an agent.
*   **Shared user boundary**: the engineer and the agents run as the same OS user,
    so the per-install secret and the ADC file are readable by an agent. The mode
    gate defends against a misbehaving agent, not a hostile local process. This is
    a documented trust boundary.
*   **Loopback only**: bind to `127.0.0.1`, validate `Host` and `Origin`, and
    leave permissive CORS (cross-origin resource sharing) off.
*   **Per-install secret**: stored with file mode `0600`, it protects the mutating
    routes and the MCP shim's connection to the daemon.
*   **Private by default**: private threads are never included in a Google
    request.
*   **Local data at rest**: the mirror stores the full document and private
    threads in plaintext under the app data directory. It relies on the OS user
    boundary; the file mode is `0600`. Encryption at rest is not provided.
*   **Redaction**: logs omit tokens, document bodies, and private thread text by
    default.

### Performance and latency

*   The daemon serves reads from the local mirror, so a read does not wait on
    Google. Each read reports the mirror's `refreshedAt`.
*   Writes are serialized per document by a mutex; latency is the Google round
    trip plus, for structural edits only, one verification read.

### Rollout and rollback

*   It does not modify the parked editor.
*   The mirror's Google-derived data is rebuildable from Google, so a bad content
    snapshot is discarded by re-pairing. Private threads are not rebuildable and
    are never discarded by a re-pair; they are exported to a file the engineer
    chooses before any rebuild.

## Risks & Mitigations

| Risk | Mitigation |
| --- | --- |
| Agent escalates its own mode | Documented trust boundary: engineer and agents share an OS user, and the mode route is protected by the same agent-readable secret. The residual risk is accepted, not sandboxed. |
| Stale mirror misleads the agent | `refreshedAt` on every read and in the panel. Content refresh is an engineer action in the panel. |
| Anchor becomes ambiguous after a refresh | Re-anchor by quoted text plus context; mark `orphaned` and surface it in the panel rather than attaching to a similar passage. |
| Google rate limits or quota exhaustion | Exponential backoff on the Docs client; surface the error and fail the task rather than retrying unbounded. |
| Partial `batchUpdate` failure (content commits, suggestion does not) | Treat as failure: check `commentUpdateState` and `suggestionResponses`, record the partial state, and do not resolve the task. |
| Credential expires mid-session | Refresh through `CredentialProvider`; on failure, mark agents offline and stop accepting writes. |
| Mirror corruption | Validate on load; stop at the last valid record; rebuild Google-derived data by re-pairing, and never discard private threads (export them first). |
| Large document exceeds the agent's context | Reads are slices addressed by reference; the agent requests only what it needs. |
| Audit log grows without bound | Rotate `audit.ndjson` at `auditMaxBytes` (default 10 MiB). |
| Refresh races a write | The per-document mutex serializes writes and refreshes. |

## Additional Resources

*   `goals/local-google-docs-agent/architecture.md` — the prior architecture
    adopted for the bundle, anchors, refresh, routes, MCP, and auth.
*   `goals/local-google-docs-agent/facts.md` — the facts gating Google comment
    writing.
*   `goals/ldocs-extension/` — the Chrome-extension shape and the agent permission
    facts (handles, grants, approval by default, serialized writes).
*   `goals/local-agent-doc-workbench/plan.md` — the most directly relevant prior
    design: durable review threads, anchor reconciliation, private and public
    visibility, a Google provider, an atomic store, and conflict-safe sync.
*   `goals/ldocs/` — the goals folder for the parked own-format editor, which
    lives at `/Users/andrei.matei/projects/ldocs/`.
*   `bin/gdocs-mcp/` — the current pull and push MCP stack, used as the comparison
    baseline and as a structural reference for `auth.ts`.
*   `apix-skills/skills/google-docs/` and `apix-skills/skills/doc-workspace/` —
    the current skill-based workaround.
*   Google Docs API reference: `writeControl.writeMode`,
    `writeControl.requiredRevisionId`, `suggestionsViewMode`,
    `commentUpdateState`, `suggestionResponses`, and the accept, reject, and
    delete suggestion requests.

## Future Improvements

*   **Reading and writing Google comments.** Read, reply to, and resolve existing
    Google comment threads, and publish private threads. Gated on a live spike
    that proves whether an anchored representation survives; Google renders
    Drive-API comments on Docs as unanchored today, and the Docs API
    `InsertCommentRequest` path is worth evaluating.
*   **A local document host.** Implement `DocumentHost` against a local editor to
    enable the offline replica without changing the agent core.
*   **Chrome side panel.** Replace the localhost page with the extension shell.
*   **Semantic search over the mirror.** If the comparison shows the agent needs to
    search inside a large document rather than navigate its structure, add
    similarity search over the mirrored content.
*   **A maintained token benchmark.** Turn the one-off comparison into a harness
    only if it shows a reduction worth protecting.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three vertical slices, each testable before the next starts.

**Path base.** Items 1–13 mix the repository root and `companion/` explicitly.
Every path from item 14 onward is relative to `companion/`.

### Slice 1 — Mirror, read, and private review (Reviewer mode end to end)

Slice gate: pair a fixture Doc, mirror it, read it over MCP, and create a private
comment that the panel displays.

#### Package configuration

1.  `companion/package.json` (Create) — name `ldocs-companion`. Pin every version;
    match the root `package.json` for shared packages. Runtime: `fastify`,
    `@fastify/vite`, `zod` (major matching the MCP SDK's peer range), `googleapis`,
    `@modelcontextprotocol/sdk`, `react`, `react-dom`. Dev: `typescript`, `tsx`,
    `vite`, `@vitejs/plugin-react`, `vitest`, `@playwright/test`, `eslint`,
    `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`,
    `eslint-plugin-import-x`, `globals`, `@types/node`, `@types/react`,
    `@types/react-dom`, `prettier`. Scripts: `dev`, `build`, `start`, `test`,
    `test:e2e`, `lint`, `typecheck`, `format`, `format:check`.
2.  `companion/tsconfig.json` (Create) — browser and UI only, mirroring the
    editor's `tsconfig.json` scope and its `moduleResolution: "Bundler"`, with the
    strict flags from `tsconfig.base.json`.
3.  `companion/tsconfig.server.json` (Create) — Node project for the daemon and
    MCP shim, emitting to `companion/dist`.
4.  `companion/vite.config.ts` (Create) — React plugin and the Fastify Vite plugin.
    Vite `root` is `companion/`, and the entry is `companion/index.html`.
5.  `companion/vitest.config.ts` (Create) — unit and architecture tests,
    `tests/**/*.test.ts`, excluding `tests/e2e`.
6.  `companion/playwright.config.ts` (Create) — browser tests. The daemon is
    started by `companion/tests/e2e/fixtures.ts`, not by this config.
7.  `companion/eslint.config.js` (Create) — the editor's baseline plus a
    `no-restricted-imports` rule: `src/core/**` may not import `src/google/**`,
    `src/daemon/**`, `src/mcp/**`, `src/ui/**`, `react`, or `react-dom`.
8.  `companion/README.md` (Create) — install, run, pair a Doc, register an agent,
    set a mode.
9.  `pnpm-workspace.yaml` (Modify) — add `packages: ["companion"]` alongside the
    existing `allowBuilds` key.
10. `tests/architecture/boundaries.test.ts` (Modify, repository root) — the
    existing test asserts the repo has no `packages:` key. Change it to assert the
    workspace has exactly one member, `companion`.
11. `eslint.config.js` (Modify) — ignore `companion/`, so the root `eslint .` does
    not lint the companion package.
12. `README.md` (Modify) — state that the repository holds two products: the
    parked editor at the root and the companion under `companion/`.

#### Core (no Google imports)

13. `companion/src/core/document-host.ts` (Create) — the `DocumentHost` interface
    and the `ReadResult` and `ApplyResult` types, as in Interfaces § Document host.
14. `companion/src/core/operations.ts` (Create) — the `Operation` union, `Mark`,
    `FormattingPolicy`, and `Reference`, types only, as in Interfaces. Validation
    rules are added in Slice 2.
15. `companion/src/core/agents.ts` (Create) — agent identity: immutable internal
    ID, case-insensitive handle, display name, online status; the registry
    interface. Identity is `agentId` plus the per-install secret.
16. `companion/src/core/policy.ts` (Create) — the three modes, the `Action` type,
    the action matrix, the default mode, and `checkGrant(mode, action)`.
17. `companion/src/core/audit.ts` (Create) — the `AuditRecord` type and the append
    interface.

#### Google adapter

18. `companion/src/google/auth.ts` (Create) — the `CredentialProvider` interface
    and a new gcloud ADC adapter. `bin/gdocs-mcp/src/auth.ts` is a structural
    reference for the OAuth and service-account path only; the ADC adapter is new
    work.
19. `companion/src/google/docs-client.ts` (Create) — `documents.get` with
    `includeTabsContent=true` and `suggestionsViewMode: "SUGGESTIONS_INLINE"`, and
    `batchUpdate` with `writeControl.writeMode` and
    `writeControl.requiredRevisionId`. Reads `commentUpdateState` and
    `suggestionResponses` from the response.
20. `companion/src/google/convert.ts` (Create) — conversion helpers that map the
    raw Google structures to the reference model: tab tree, heading outline,
    structural paths, and UTF-16 ranges. Owns the UTF-16 conversion. It does not
    build the index.
21. `companion/src/google/host.ts` (Create) — `GoogleDocsHost`, implementing
    `DocumentHost` and the operation-to-`batchUpdate` mapping. The mapping is
    exhaustive: `insert` → `insertText`; `delete` → `deleteContentRange`;
    `replace` → `deleteContentRange` then `insertText`; `format` →
    `updateTextStyle`; `create-tab` → `addDocumentTab`; `create-named-range` →
    `createNamedRange`. SUGGEST uses the same requests with
    `writeControl.writeMode: "SUGGEST"`, except `create-tab` and
    `create-named-range`, which Google rejects in SUGGEST and which the mode check
    refuses before the call.

#### Mirror

22. `companion/src/mirror/bundle.ts` (Create) — the bundle layout, schema
    versions, validation, and the atomic write primitives (temporary file, flush,
    rename).
23. `companion/src/mirror/store.ts` (Create) — typed per-document accessors for
    the manifest, content, private threads, agent registry, and audit log, built
    on the bundle primitives.
24. `companion/src/mirror/reference-index.ts` (Create) — the sole builder of the
    in-memory index from the raw response, using the helpers in `convert.ts`; it
    resolves a `Reference` to a range and a range to a `Reference`.
25. `companion/src/mirror/anchors.ts` (Create) — the re-anchor algorithm: exact
    range, then a unique quoted-text-plus-context match (context window of 32
    UTF-16 units on each side, whitespace-normalized, case-sensitive), then
    `orphaned`. A match is unique only if exactly one candidate matches;
    otherwise the anchor is `orphaned`.

#### Daemon

26. `companion/src/daemon/config.ts` (Create) — data directory, loopback host, the
    port rule (fixed default `43120`, `LDOCS_COMPANION_PORT` override,
    OS-assigned `0` in tests, persisted in `install.json`), `auditMaxBytes`
    (default 10485760), and per-install secret creation with file mode `0600`.
27. `companion/src/daemon/server.ts` (Create) — the Fastify app: origin and host
    validation, secret-protected mutating routes, the `@fastify/vite` registration
    that serves the panel, and the route registrations.
28. `companion/src/daemon/routes/documents.ts` (Create) — pair a Doc
    (`POST /api/v1/documents/open { url }`, which fetches the Doc and writes
    `manifest.json`), read the manifest and tabs, refresh content.
29. `companion/src/daemon/routes/agents.ts` (Create) — list agents, set a mode,
    pause, disconnect.
30. `companion/src/daemon/routes/threads.ts` (Create) — create a private thread,
    reply, resolve, reopen.
31. `companion/src/daemon/routes/events.ts` (Create) — the SSE stream. Event
    types and payloads: `comment` → `{ threadId }`; `task` → `{ taskId, state }`;
    `agent` → `{ agentId, status, mode }`; `mirror-refresh` → `{ refreshedAt }`.
32. `companion/src/daemon/main.ts` (Create) — entry point: read config, build the
    server, listen, write `install.json` for the MCP shim.

#### MCP transport

33. `companion/src/mcp/client.ts` (Create) — authenticated loopback client used by
    the shim.
34. `companion/src/mcp/server.ts` (Create) — the Slice 1 tools only:
    `create_private_comment`, `reply_to_thread`, `resolve_thread`, and the read
    resources. `list_tasks`, `next_task`, `ack_task`, `propose_edit`, and
    `apply_edit` are added in Slice 2.
35. `companion/src/mcp/main.ts` (Create) — stdio entry point that reads
    `install.json` and runs the shim.

#### Panel

36. `companion/index.html` (Create) — panel entry document at the Vite root.
37. `companion/src/ui/main.tsx` (Create) — React mount.
38. `companion/src/ui/api.ts` (Create) — the daemon HTTP client and the SSE
    subscription. Methods: `pair(url)`, `getManifest()`, `getTabs()`, `getTab(id)`,
    `refreshContent()`, `listAgents()`, `setMode(agentId, mode)`, `pause(agentId)`,
    `listThreads()`, `createThread(input)`, `reply(threadId, body)`,
    `resolve(threadId)`, `subscribe(handlers)`.
39. `companion/src/ui/App.tsx` (Create) — panel shell. Props: `{ api: CompanionApi }`.
40. `companion/src/ui/components/AgentList.tsx` (Create) — props
    `{ agents: Agent[]; onPause: (id: string) => void }`.
41. `companion/src/ui/components/ModeControl.tsx` (Create) — props
    `{ agentId: string; mode: Mode; onChange: (mode: Mode) => void }`.

#### Tests

42. `companion/tests/architecture/core-boundaries.test.ts` (Create) — asserts
    `src/core/**` imports none of `src/google/**`, `src/daemon/**`, `src/mcp/**`,
    `src/ui/**`, `react`, or `react-dom`.
43. `companion/tests/core/policy.test.ts` (Create) — every mode and action
    combination, including the Reviewer refusal, the Suggestion refusal of
    `create-tab` and `create-named-range`, and the default mode.
44. `companion/tests/mirror/anchors.test.ts` (Create) — duplicate quotes, changed
    prefix and suffix, insertions before a selection, deleted text, ambiguous
    matches, Unicode, and orphan marking.
45. `companion/tests/mirror/reference-index.test.ts` (Create) — tab tree, outline,
    and range resolution against the fixture.
46. `companion/tests/google/host.test.ts` (Create) — the operation-to-`batchUpdate`
    mapping for `EDIT` and `SUGGEST`, and partial-failure handling with a fake
    client.
47. `companion/tests/daemon/routes.test.ts` (Create) — origin and secret
    enforcement, and the document, agent, and thread routes.
48. `companion/tests/mcp/server.test.ts` (Create) — the Slice 1 resources and
    tools, and that a Reviewer agent cannot call an edit tool.
49. `companion/tests/fixtures/google-document.json` (Create) — a fixture response
    containing nested tabs, headings, lists, a table, and a suggestion.
50. `companion/tests/fixtures/fake-host.ts` (Create) — a `DocumentHost`
    implementation reading the fixture, injected when the
    `LDOCS_COMPANION_FAKE_HOST` environment variable is `1`.
51. `companion/tests/helpers/runtime.ts` (Create) — builds and spawns the daemon on
    an OS-assigned loopback port and waits for readiness.
52. `companion/tests/e2e/fixtures.ts` (Create) — the Playwright fixture that starts
    the daemon through the helper with the fake host.
53. `companion/tests/e2e/companion.spec.ts` (Create) — with the fake host, pair the
    fixture, register an agent, read a tab, and create a private comment that the
    panel displays.

### Slice 2 — Permission modes and the write path

Slice gate: a Suggestion-mode agent's edit is stored as a suggestion and is not
applied to the document, and an Author-mode agent creates a tab. The default-suite
proxy for the gate is `write-queue.test.ts`.

54. `companion/src/core/operations.ts` (Modify) — add the validation rules from
    Interfaces § Operations.
55. `companion/src/core/tasks.ts` (Create) — the `Task` type, its states, and the
    queue the agent drains.
56. `companion/src/daemon/write-queue.ts` (Create) — the per-document mutex, the
    mode check, the revision fetch and re-anchor, the request build, and the
    success criteria from Request flows § Write.
57. `companion/src/daemon/routes/tasks.ts` (Create) — queue a task, list tasks and
    their state.
58. `companion/src/mcp/server.ts` (Modify) — add `list_tasks`, `next_task`,
    `ack_task`, `propose_edit`, and `apply_edit`.
59. `companion/src/ui/components/TaskQueue.tsx` (Create) — props
    `{ tasks: Task[]; onQueue: (agentId: string, prompt: string) => void }`.
60. `companion/tests/daemon/write-queue.test.ts` (Create) — mode refusal, stale
    revision, partial failure, the structural-edit re-read, and audit records.
61. `companion/tests/core/tasks.test.ts` (Create) — task queueing and draining.
62. `companion/tests/live/suggestion.spec.ts` (Create, opt-in) — against a
    disposable Doc, asserts a `writeMode: SUGGEST` edit appears as a suggestion
    and cannot be committed. Requires credentials; excluded from the default
    suite.

### Slice 3 — Panel completion, audit view, and staleness

Slice gate: the panel shows live agent activity and the mirror's staleness.

63. `companion/src/ui/components/ActivityFeed.tsx` (Create) — props
    `{ records: AuditRecord[] }`; live agent activity from the audit log.
64. `companion/src/ui/components/StalenessBanner.tsx` (Create) — props
    `{ refreshedAt: string; onRefresh: () => void }`.
65. `companion/src/mirror/store.ts` (Modify) — rotate `audit.ndjson` at
    `auditMaxBytes`.
66. `companion/tests/e2e/panel.spec.ts` (Create) — activity feed and staleness
    indicator.

### Verification Plan

*   **Compilation/Build**: `pnpm --filter ldocs-companion build`.
*   **Unit Tests**: `pnpm --filter ldocs-companion test`.
*   **Static Analysis & Linting**: `pnpm --filter ldocs-companion lint` and
    `pnpm --filter ldocs-companion typecheck`.
*   **Formatting**: `pnpm --filter ldocs-companion format:check`.
*   **E2E/Integration**: `pnpm --filter ldocs-companion test:e2e`, which starts a
    daemon through `tests/e2e/fixtures.ts` on an OS-assigned loopback port with the
    fake host and drives the panel in Chromium.
*   **Root gate**: `pnpm verify` at the repository root, so the editor's gate still
    passes after the workspace change and the modified `boundaries.test.ts`.
*   **Opt-in live test**: `companion/tests/live/suggestion.spec.ts` against a
    disposable Google Doc. Requires credentials; not part of the default suite.

--------------------------------------------------------------------------------

*Drafted with EGM*
