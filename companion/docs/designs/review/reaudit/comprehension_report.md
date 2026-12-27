# Comprehension Report (Re-audit) — Stage 6

*   **Target:** `ldocs/companion/docs/designs/companion.md` (896 lines, revised)
*   **Reviewer:** egm-comprehension
*   **Standard:** Re-implementation Standard
*   **Date:** 2026-11-21
*   **Note:** re-audit after the revision pass.

## Resolution status of the first-pass findings

**Closed:** #5 (re-anchor algorithm now specified), #10 (addressed-comment tasking
removed), #14 (mapping examples given), #15 ("parked editor" defined at L24), #16
(M0 jargon dropped), #17 (tsconfig split corrected), #21 (absolute paths), #24
(workaround defined), #25 partially, #27 partially, #28 partially, #32 (workspace
edit corrected).

**Still open or partly closed:** #1, #2, #3, #4, #7, #8, #9, #11, #12, #13, #18,
#19, #20, #22, #29, #30, #31. Details below.

## 🔴 Blocker

### B1. `Operation` types are incomplete — `Mark` is never defined

*   **Scope:** Interfaces `Operations` (L409–422); used at L413 and L419.
*   **Gap:** `FormattingPolicy` variants are named but not explained, and `Mark` —
    the only element of `{ marks: Mark[] }` and of the `format` kind — has no
    definition in this document or the deferred prior document. `format`,
    `insert`/`replace` formatting, and the `updateTextStyle` mapping cannot be
    implemented.
*   **Change:** Define `type Mark` with its fields and allowed values inline, and
    one line each for `match-previous`, `match-next`, and `namedStyle` semantics.

### B2. `DocumentHost` return types are undefined and no method has an error contract

*   **Scope:** Interfaces `Document host` (L440–458); prior finding #2.
*   **Gap:** `ReadResult`, `CommentRef`, and `RemoteComment` appear only as return
    types and are never defined. `ApplyResult` is described only in prose. No
    method states its failure mode.
*   **Change:** Add typed definitions for `ReadResult`, `CommentRef`,
    `RemoteComment`, and `ApplyResult`, and a one-line error contract per method.

### B3. The anchor model is self-contradictory: prior-art `ReviewAnchor` versus the new `Reference`

*   **Scope:** Prior art L209–213; Document mirror L278–285; Interfaces `Reference`
    L399–407.
*   **Gap:** The document says it adopts the prior anchor model, then defines
    `Reference` without `snapshotHash` and without any `status` field, and with
    `structuralPath: number[]` where the prior model uses `structuralPath?: string`.
    The Document mirror and the Risks row (L630) require marking a reference
    `orphaned`, but there is no field to hold that state.
*   **Change:** State that `Reference` replaces `ReviewAnchor`, add the `status`
    field, and either keep or drop `snapshotHash`.

### B4. Slice 1 cannot build: `Operation` is consumed in Slice 1 but created in Slice 2

*   **Scope:** items 14, 16, 44 (Slice 1) versus item 53 (Slice 2).
*   **Gap:** Slice 1's `DocumentHost`, `policy.ts`, and policy tests depend on the
    `Operation` union, which is declared a Slice 2 deliverable. Slice 1's gate is
    unreachable as written.
*   **Change:** Move `src/core/operations.ts` into Slice 1, or state that Slice 1
    ships the type and Slice 2 adds only validation.

### B5. Persisted file schemas are still undefined

*   **Scope:** Document mirror (L262–272); plan items 22–23; prior finding #9.
*   **Gap:** `manifest.json`, `agents.json`, `install.json`, and `audit.ndjson`
    remain one-line comments. The deferral to the prior document does not cover
    `agents.json` or `audit.ndjson`, which exist only in the companion, and the
    prior bundle layout differs (it has `diagnostics/` and
    `review/local-threads.json`).
*   **Change:** Add a typed schema per file, the `schemaVersion` value, and the
    audit record shape; correct the deferral claim to list only the files actually
    shared with the prior document.

### B6. Pairing a Google Doc is still never described

*   **Scope:** Overview L11–13, Goals L79, CUJ 1 L151, plan item 29, README item;
    prior finding #7.
*   **Gap:** "Pair" is used as self-evident. How the document ID or URL is
    obtained, what scopes and consent are needed, and what pairing writes into
    `manifest.json` are unstated. The prior document's
    `POST /api/v1/documents/open` is never connected to the word "pair".
*   **Change:** Add a short pairing flow, or explicitly equate "pair" with the
    prior document's open-document route and link it.

## 🟡 Major

### M1. Operation naming does not reconcile across the matrix, the tools, and `checkGrant`

Matrix L424–436 versus tools L483–491 versus `checkGrant` L735–737 versus the
union L415–421. The matrix's comment operations are not members of the union, so
`checkGrant(mode, operation)` has an undefined input domain, and the matrix names
differ from the tool names. `next_task` and task acknowledgement are in prose but
absent from the tools table. **Change:** add comment operations to the union (or
state that `checkGrant` takes a separate `Action` type), align the names, and add
`next_task` and acknowledgement to the tools table.

### M2. MCP resources and tools still have no output or error schemas

L478–491. URIs and inputs are given, but no tool states its result shape or
failure behavior, no resource states its payload fields, and `threadId` is
undefined. **Change:** give each tool's result and error shape, each resource's
top-level payload keys, and define `threadId`.

### M3. HTTP routes still have no request or response bodies or status codes

L460–474. Method, path, auth, and purpose are given, but no bodies or statuses,
including the five delta routes. **Change:** add request and response schemas and
error statuses for the delta routes, and state where the shared routes' bodies are
defined.

### M4. Suggestion-mode versus author-mode `batchUpdate` mapping is only exemplified

Item 21 (L752–756), §Permission modes L303–305, item 47. The mapping is "(for
example …)" with no statement of how `SUGGEST` differs from `EDIT` per operation,
and the two SUGGEST-unsupported operations have no counterpart. **Change:** state
the exact request per operation for `EDIT` and `SUGGEST`, and mark the two
unsupported operations.

### M5. Task lifecycle states and the acknowledgement mechanism are never enumerated

§Request flows Task L308–313, items 54 and 56. "Drains" and "acknowledges" imply
states but none are named, and the acknowledgement call is not in the tools table.
**Change:** enumerate the task states and transitions and name the acknowledgement
tool or route.

### M6. "Agent session" is still undefined

Item 27, `core/agents.ts` "session ID". A session concept is introduced with no
definition, lifecycle, or relation to registration and online status. **Change:**
define session versus registration versus connection, and the lifecycle.

### M7. SSE event payloads are undefined

Item 32, `ui/api.ts`. Four event types are named with no payload fields.
**Change:** enumerate the event types with their payload fields.

### M8. Duplicate relative path: `tests/architecture/boundaries.test.ts` is both Modify and Create

Items 10 and 43. Slice paths are relative to `companion/`, but item 43's path is
byte-identical to the root test in item 10. Read literally, the plan both modifies
and creates one file. **Change:** prefix the slice paths with `companion/`, or
write item 43 as `companion/tests/architecture/boundaries.test.ts`.

### M9. Google credential acquisition still lacks setup steps and exact scopes

§Credential boundary L342–349, item 18. `ADC` is expanded, but no setup steps,
consent, or exact scopes are given, and the document says the adapter is "adapted
from `bin/gdocs-mcp/src/auth.ts`" while Alternative F says that file uses OAuth2
and service-account JSON, not ADC. **Change:** state the exact scopes, the ADC
setup prerequisite, and precisely which parts of `auth.ts` are reused.

### M10. The core `DocumentHost` interface leaks Google-specific concepts

§Components 4 versus `DocumentHost` L440–458 (`writeMode: "EDIT" | "SUGGEST"`,
`ApplyResult` carrying `commentUpdateState` and `suggestionResponses`). The stated
invariant is that the core is Google-free, yet its central interface exposes
Google write modes and response fields. **Change:** either move the Google fields
out of the core interface (the adapter translates to a neutral result), or state
that the model is intentionally Google-shaped and the invariant covers imports
only.

## 🟢 Nit

*   **N1. `EGM` undefined.** L896.
*   **N2. `MCP` never expanded.** First used L54.
*   **N3. `SSE` used before expansion.** Used L192, expanded L211.
*   **N4. `Plannotator` still not defined or linked.** Alternative G.
*   **N5. Default port value not stated.** Item 26.
*   **N6. `pause`, `disconnect`, `reopen`, "online status" still one-word.**
*   **N7. Published "unanchored" comment representation undefined.** L664–667.
*   **N8. Root gate command wrong or redundant.** L888–890. Replace with
    `pnpm verify`.
*   **N9. "grant" still never explicitly defined.** L241, L293, L133.
*   **N10. `includeTabsContent` and `suggestionsViewMode` values missing from the
    API-reference list.** L657–660.
*   **N11. `revision` versus `refreshedAt` relationship undefined.** L266, L287–289,
    L327–330.

## Reviewer's note on confidence

The reviewer did not read `goals/local-agent-doc-workbench/plan.md`,
`goals/ldocs-extension/*`, or `apix-skills` sources (only confirmed they resolve).
Risk: several findings (B4, M1, M8) are plan-internal contradictions a reader
could resolve by inference, but they violate the Zero-Assumption Rule as written.
