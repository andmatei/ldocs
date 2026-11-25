# Comprehension Report — Stage 6 (Comprehension Test)

*   **Target:** `ldocs/companion/docs/designs/companion.md`
*   **Reviewer:** egm-comprehension
*   **Standard:** Re-implementation Standard
*   **Date:** 2026-11-21

Findings are from a naive engineer with only the document as a guide. Each gives
the location, the comprehension gap, and the proposed change.

## 🔴 Blocker

### 1. Constrained edit operations have no schema

*   **Scope:** `core/operations.ts` (511–513), §Write (273), §Permission modes
    (254), tool `apply_edit` (583).
*   **Gap:** The union members (`insert, delete, replace, format, create-tab,
    create-named-range`) are named but never shaped: required and optional
    fields, how `format` is expressed, how `create-tab` and `create-named-range`
    carry arguments, or how `replace` anchors its new text. The `batchUpdate`
    mapping cannot be written.
*   **Change:** Specify each operation as a typed object with field names, types,
    and which reference fields are required per operation, plus validation rules.

### 2. `DocumentHost` interface has method names but no contracts

*   **Scope:** `core/document-host.ts` (521–523).
*   **Gap:** "read, apply-operation, create-comment, reply, resolve,
    list-comments, revision" are bare names. Parameter types, return types, error
    contracts, and what `revision` returns are unstated, yet this is "the only
    way the core reaches a document."
*   **Change:** Give the full interface with typed signatures and the error and
    edge behavior of each method.

### 3. MCP resources and tools have no input/output schemas

*   **Scope:** `mcp/server.ts` (581–584).
*   **Gap:** Resources and tools are listed by name only. No URIs, argument
    schemas, return shapes, or failure behavior.
*   **Change:** Define each resource URI and payload, and each tool's input schema
    and result and error shape.

### 4. HTTP routes have no contract

*   **Scope:** `daemon/routes/*` (565–576).
*   **Gap:** Routes are described in prose. No methods, paths, request or response
    bodies, or status codes. The UI client cannot be built against this.
*   **Change:** An endpoint table with method, path, auth requirement, request,
    response, and error cases.

### 5. Re-anchor algorithm is under-specified but tested precisely

*   **Scope:** §Document mirror (244–248), `mirror/anchors.ts` (551–553), tests
    (622–624).
*   **Gap:** "exact range, then unique quoted-text-plus-context match, then
    orphaned" leaves context length, uniqueness, normalization (whitespace,
    Unicode, case), and the "ambiguous" condition undefined, while the tests
    demand specific behavior.
*   **Change:** Specify the matching procedure (normalization, context length,
    tie rules, fallback order) and the precise `orphaned` condition.

### 6. Task delivery to a connected agent is architecturally undefined

*   **Scope:** §Request flows "Task" (263–265), `daemon/sessions.ts` (559),
    `core/tasks.ts` (514).
*   **Gap:** The daemon "routes the task to that agent's session," but the
    transport is a stdio MCP shim that answers calls the agent makes; it cannot
    push work. How a connected agent starts working is never described.
*   **Change:** Describe the delivery mechanism (agent polls `list_tasks`, or a
    blocking `next_task`), including how a pending task is surfaced and
    acknowledged.

### 7. Pairing a Google Doc is never described

*   **Scope:** §Goals (72), CUJ 1 (129), `routes/documents.ts` (565), README task
    (500).
*   **Gap:** "Pair a Doc" is used as if self-evident. How `documentId` is
    obtained, what scopes or consent are needed, and what pairing writes into
    `manifest.json` are unstated.
*   **Change:** Add a pairing flow: inputs, scopes, steps, resulting state.

### 8. Google credential acquisition is named but not specified

*   **Scope:** `google/auth.ts` (527–528), §Credential boundary (289–292).
*   **Gap:** Assumes the reader knows ADC, `gcloud`, and the required scopes.
    Setup prerequisites are absent, yet the credential boundary depends on them.
*   **Change:** Define the `CredentialProvider` interface and the exact ADC setup
    steps and scopes, or link to them.

### 9. Persisted file schemas are not defined

*   **Scope:** §Document mirror (228–238), `mirror/bundle.ts` and `store.ts`
    (545–548).
*   **Gap:** `manifest.json`, `agents.json`, `install.json`, and `audit.ndjson`
    appear only as one-line comments. Field types, requiredness, the
    `schemaVersion` value, and the audit record shape are unstated.
*   **Change:** Give a typed schema per file, including the schema version and the
    audit NDJSON record shape.

### 10. Addressed-comment task detection contradicts the no-polling non-goal

*   **Scope:** §Non-Goals (105), §Request flows "Task" (263), CUJ 1 (131).
*   **Gap:** Tasks can be created by a Google comment "addressed to the agent's
    handle," but automatic background polling is a non-goal, so the daemon cannot
    discover a new comment. The address syntax is also undefined.
*   **Change:** State the detection mechanism that replaces polling (for example
    a panel-triggered comments refresh) or reconcile the non-goal, and define the
    address syntax.

## 🟡 Major

### 11. Post-write verification semantics undefined

§Write step 5 (280–281), write queue (562). "Verifies the content and formatting"
does not say what is compared, what tolerance exists, or what counts as failure,
yet the tests require a defined failure case. **Change:** state the comparison
and the pass/fail criteria.

### 12. `reference` sub-fields are named but not defined

§Document mirror (244). `structuralPath` is undefined, and `tabId` versus
`startIndex` semantics relative to Google's tab-scoped indices are unstated.
**Change:** define each field's type and meaning, especially `structuralPath` and
the index coordinate space.

### 13. Proposal and task lifecycle states are never enumerated

`core/proposals.ts` (517–518), `core/tasks.ts` (514), `routes/tasks.ts` (570).
"Lifecycle states" are referenced but never named. **Change:** enumerate the
states and transitions for tasks and for proposals and private threads.

### 14. Suggestion-mode operation to `batchUpdate` mapping is not specified

`google/host.ts` (539–541), §Permission modes (255), CUJ 2. The mapping is the
hard part of suggestion mode and is left as a name. **Change:** specify how each
constrained operation becomes a `batchUpdate` request for `EDIT` and for
`SUGGEST`.

### 15. "parked editor" is never defined

§Overview (22–24), §Repository layout (311), §Rollout (429), plan (473, 499).
"Parked" is load-bearing but undefined. **Change:** define what parked means and
link to the editor's location and state.

### 16. "replicates the parked editor's M0 setup" — undefined milestone

Line 197, also 493. "M0 setup" is an undefined internal milestone, and the setup
is not reproduced. **Change:** inline the concrete setup, or drop the milestone
jargon and reference the specific files.

### 17. Wrong file named for `moduleResolution: "Bundler"`

Lines 488–490. `tsconfig.base.json` contains no `moduleResolution`; it is in the
root `tsconfig.json`. **Change:** point to `tsconfig.json` for
`moduleResolution` and `tsconfig.base.json` for the strict flags.

### 18. "grants" versus "modes" terminology is never reconciled

§Components (206), §Additional Resources (435), §Permission modes (258). "Grant"
is used but never defined. **Change:** define "grant" and its relationship to
mode, or remove the term.

### 19. "agent session" versus "agent connection" is never defined

`daemon/sessions.ts` (559), §Request flows "Task" (265). A session concept is
introduced without definition or relation to the registry or online status.
**Change:** define what a session is, its lifecycle, and how it relates to an
agent registration and a shim connection.

### 20. SSE event payloads are undefined; "recovery notifications" is unexplained

`routes/events.ts` (573–574), `ui/api.ts` (592). No event names, payload shapes,
or meaning of "recovery." **Change:** enumerate SSE event types with payload
schemas and define "recovery."

### 21. Additional Resources point to files that do not resolve from the repo

§Additional Resources (433–445). `goals/*`, `bin/gdocs-mcp`, and `apix-skills/*`
are given without a base root and do not resolve from the `ldocs` repo. Several
are load-bearing. **Change:** give resolvable absolute or repo-relative paths (or
URLs), or inline the needed facts.

### 22. Benchmark task set is not defined, yet token reduction is a hard goal

§Token benchmark (294–300), `benchmarks/tasks.json` (607–609), Goals (90–95).
The success criterion depends on "a fixed set of document tasks" given only as
"for example." **Change:** specify the exact task set, inputs, and file schema,
and the attribution method.

### 23. Fixture Google response shape is assumed, not documented

`tests/fixtures/google-document.json` (639), `google/convert.ts` (536–538). The
expected input shape is neither shown nor linked. **Change:** link the Docs API
response schema (and the `documents.get` fields used) or include a trimmed
example.

### 24. `gdocs-mcp` and the skill workaround are referenced without definition

§The current workaround (44–48), benchmark baseline (440–441). The skills,
`working.md` and `facts.md`, and `gdocs-mcp` are central but undefined and
unlinked. **Change:** one-line definitions plus resolvable links.

## 🟢 Nit

### 25. Undefined acronyms and terms

EGM (660), DRI (379), NDJSON (222), SSE (177), MCP (184), CRDT (342), CUJ (125),
CORS (413), ADC (528). Expand on first use or link.

### 26. `Plannotator` referenced with no definition or link

Line 397. Add a link.

### 27. Google-specific fields used without definition or link

`quotedFileContent`, `commentUpdateState`, `suggestionResponses`,
`includeTabsContent`, `writeControl.writeMode` and `requiredRevisionId`
(277–278, 532–535). Add a Docs and Drive API reference link.

### 28. "mutating routes" is not enumerated

Lines 196, 414, 564. State which routes require the per-install secret.

### 29. Port selection is ambiguous

Line 557 and line 648. State the default port and when an OS-assigned port is
used.

### 30. `pause`, `disconnect`, `reopen`, and "online status" behaviors undefined

Lines 217, 507, 568, 571. One line each.

### 31. Remote "unanchored" marker undefined

Lines 160, 286–287. State how an unanchored published comment is represented in
Google.

### 32. `pnpm-workspace.yaml` edit described against a file of a different shape

Line 470. The current file has only `allowBuilds:`; state that
`packages: ["companion"]` is added alongside it.

## Reviewer's note on confidence

The reviewer did not attempt to locate `bin/gdocs-mcp` or `apix-skills/` outside
`/Users/andrei.matei/projects`, so findings 21 and 24 report them as unresolved
from the document's own frame of reference; if they live elsewhere, the document
still fails to say where. The near-duplicate `companion/design_draft.md` and the
existing `review/zoom_out_report.md` were not audited.
