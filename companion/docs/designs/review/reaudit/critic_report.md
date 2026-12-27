# Critic Report (Re-audit) — Stage 7

*   **Target:** `ldocs/companion/docs/designs/companion.md` (feature specification, lines 1–678)
*   **Reviewers:** egm-design, egm-structural, egm-style
*   **Standard:** Feature Spec Standard
*   **Date:** 2026-11-21
*   **Note:** re-audit after the revision pass.

Consolidated and de-duplicated. **[multi]** marks findings raised independently by
more than one reviewer.

## Resolution of first-pass findings

**Structural:** prior Blocker 5 (missing Risks & Mitigations) resolved; prior
Major 15 (transport and write-conflict left open) resolved. No new structural
blockers or majors.

**Style:** the clearly subjective language is gone and load-bearing jargon is
defined. No style blockers or majors. Residual nits below.

## 🔴 Blocker

### 1. The write success criterion rejects every valid plain edit **[design]**

*   **Where:** Request flows → Write, L331–334.
*   **Flaw:** The flow requires success only when `commentUpdateState ==
    ALL_SAVED`. Per the Docs API, a batch with no comment or suggestion requests
    returns `NO_UPDATES_REQUESTED` — which is every author-mode text edit. As
    written, the daemon would mark every plain `apply_edit` as a failure and
    record a partial state, even though the content committed. The
    `suggestionResponses` clause is meaningful only in SUGGEST mode, and the
    "expected" id cannot be known before the call because ids are server-generated.
*   **Change:** Make the criterion request-dependent. Require `ALL_SAVED` only
    when the batch includes comment or suggestion requests; accept
    `NO_UPDATES_REQUESTED` for pure edits; scope the `suggestionResponses`
    assertion to SUGGEST and assert a non-empty `createdSuggestionIds`. State all
    three enum values.

### 2. "Rebuild by re-pairing" destroys non-rebuildable private threads **[design]**

*   **Where:** Rollout, L620–622; Risks "Mirror corruption", L634; bundle
    `comments/local-threads.json`, L268.
*   **Flaw:** The design says the mirror "is rebuildable from Google, so a bad
    local state is discarded by re-pairing." But private threads are local-only by
    design and cannot be reconstructed from Google, so a re-pair deletes all
    private review work — the artifact the product exists to protect. This is a
    data-loss failure embedded in a mitigation.
*   **Change:** Split the store into Google-rebuildable data and the
    non-rebuildable local-thread store; rebuild only the former; state that
    private threads are never discarded by a rebuild, and add a backup or export
    path.

### 3. The anchor model contradicts itself: `Reference` has no status field **[design, comprehension]**

*   **Where:** Prior art L209–213; Document mirror L278–285; Interfaces `Reference`
    L399–407.
*   **Flaw:** The document claims to adopt the prior anchor model
    (`snapshotHash`, `tabId`, structural path, UTF-16 range,
    `attached | remapped | orphaned`), then defines a different `Reference` with
    no `status` field, no `snapshotHash`, renamed range fields, and
    `structuralPath: number[]` versus the prior `structuralPath?: string`. The
    mirror and the Risks register promise to mark a reference `orphaned`, but
    there is no field to hold that state. The adoption claim is false and the
    mitigation is unimplementable as typed.
*   **Change:** Add `status: "attached" | "remapped" | "orphaned"` to `Reference`,
    state that `Reference` replaces `ReviewAnchor`, and either keep or drop
    `snapshotHash`.

## 🟡 Major

### 4. The publish cut rests on a premise the design's own API surface has superseded **[design]**

Non-Goals L103–104; Future Improvements L664–667; Google adapter L239–240. The
justification is that Google does not render Drive-API comments anchored to Docs
content — but that is Drive-specific. Since the 2026-09-30 Docs API release,
`documents.batchUpdate` supports `InsertCommentRequest` with a `range` anchor,
and reply and resolve via `AddCommentReplyRequest`. The design never evaluates
using the Docs API instead of the Drive client for comments. **Change:** correct
the premise, evaluate Docs-API anchored comments, and reframe the spike as
"does a Docs-API-inserted anchored comment round-trip". The same reasoning argues
for consolidating comment operations onto the Docs API.

### 5. Reviewer's "write path: none" contradicts the matrix allowing reply and resolve **[design]**

Permission modes table L301; Mode-by-operation matrix L434; tools
`reply_to_thread` and `resolve_thread` L487–488. Replying to or resolving a Google
thread is a Google mutation, yet Reviewer's write path is "none". The tools also
never say whether `threadId` is a local private thread or a Google thread.
**Change:** split "write path" into content writes and comment writes, and define
thread identity and the per-mode permission for Google comment mutations.

### 6. `propose_edit` and `apply_edit` contradict "writeMode set from the mode" **[design]**

Write flow step 4 L329–330; tools L489–490. `writeMode` is derived from the
agent's mode, so in Author mode `propose_edit` would issue `writeMode: EDIT` and
land immediately, making it identical to `apply_edit`. **Change:** derive
`writeMode` from the tool intent, not only the mode, and state that an Author-mode
agent may deliberately issue SUGGEST.

### 7. The staleness mitigation references a refresh the MCP surface cannot perform **[design]**

Risks "Stale mirror" L629; tools L483–491. The mitigation says "the agent can
request a content refresh", but there is no refresh tool, and the resources are
read-only. **Change:** add a refresh tool, or delete the agent-refresh claim and
state that refresh is engineer-only via the panel.

### 8. The task flow is incomplete **[design]**

Architecture diagram L197; bundle layout L262–272; Request flows "Task" L308–313;
tools L483–491. The queue has no location in the bundle layout; task states and
transitions are never named; the acknowledgement call and `next_task` are absent
from the tools table; and how an idle stdio agent learns a task exists is
unstated. **Change:** add a task store or state it is in-memory, enumerate the
states and transitions, add `next_task` and the ack tool, and state the surfacing
trigger.

### 9. Core types are undefined **[design, comprehension]**

Interfaces `Operations` L409–422 and `Document host` L440–458. `Mark`,
`ReadResult`, `CommentRef`, and `RemoteComment` have no definitions in this
document or the prior one; `FormattingPolicy` variants are unexplained;
`ApplyResult` exists only in prose; no method states a failure mode. **Change:**
define the types inline and give each method a one-line error contract.

### 10. Persisted schemas are undefined and the deferral is overbroad **[design, comprehension]**

Document mirror L262–272; deferral L223 and L392–394. `agents.json` and
`audit.ndjson` exist only in the companion, and the layout differs from the prior
bundle (`comments/local-threads.json` versus prior `review/local-threads.json`;
`diagnostics/` dropped), yet the document says anything not described below is
defined by the prior document. **Change:** give typed schemas and a
`schemaVersion` per file, and correct the deferral to name only the files genuinely
shared.

### 11. Pairing is never described **[design, comprehension]**

Goals L79; CUJ 1 L151; HTTP routes L464. How the document id or URL is obtained,
the scopes and consent required, and what pairing writes to `manifest.json` are
unstated, and the prior open-document route is never connected to the word.
**Change:** add a short pairing flow, or equate "pair" with the prior
open-document route and link it.

### 12. `checkGrant(mode, operation)` has an undefined input domain **[design, comprehension]**

`Operation` union L415–421; matrix L426–434; tools L483–491. The matrix includes
`create-comment`, `reply`, and `resolve`, but those are not members of
`Operation`, so `checkGrant` cannot accept them, and matrix names differ from tool
names. **Change:** add comment actions to the union or define a separate `Action`
type, and align the names.

### 13. Suggestion-mode `format` is contradictory **[design]**

Permission modes prose L304; matrix L431. The matrix marks `format` allowed in
Suggestion, but Google rejects suggesting document-format, header and footer, and
table-column style updates. The prose's "some style updates" gives pre-validation
nothing to act on. **Change:** mark `format` conditionally allowed and state the
pre-validation rule by style type.

### 14. `DocumentHost` leaks Google concepts into the core it claims keeps Google out **[design, comprehension]**

Agent core L241–245; `DocumentHost` L440–458. `writeMode: "EDIT" | "SUGGEST"` and
`ApplyResult.commentUpdateState` and `suggestionResponses` are Google API names
inside `src/core/`, contradicting the stated invariant. **Change:** move the
Google fields behind the adapter, or state that the invariant covers imports only
and the model is intentionally Google-shaped.

### 15. The credential mechanism is contradictory and unscoped **[design, comprehension]**

Credential boundary L342–349; Alternative F L564–569; Additional Resources
L652–654. The spec adopts gcloud ADC, but Alternative F says to seed
`bin/gdocs-mcp/src/auth.ts`, which uses OAuth2-interactive and service-account JSON
with scope `drive.file` — there is no ADC adapter to adapt. No exact scopes or
setup are given. **Change:** pick one mechanism, state the scopes and the ADC
setup, and correct the "adapted from `auth.ts`" claim.

### 16. Missing risks: local data at rest, and refresh versus write races **[design]**

Risks register L624–636; mutex L339–340. The prior HIGH risk "local data
sensitivity" was dropped: the mirror stores the full document and private threads
in plaintext with no at-rest stance stated, despite the private-by-default
premise. Separately, the mutex is scoped to agent writes only, so a refresh can
race a write's re-anchor. **Change:** add a data-at-rest row, and state that the
mutex also serializes refresh against write.

### 17. "Distinct engineer action" is undefined **[design, zoom-out]**

HTTP routes L468 and L474; Security L605; Risks L628. The per-install secret is
agent-readable, so an undefined engineer action the agent could also perform is not
a boundary. **Change:** define the mechanism concretely with a test that an agent
token cannot call the mode route, or delete the phrase and state the escalation is
accepted, not defended.

### 18. Problem 1 is not fully closed by the design **[design]**

The Problem L36–39; Risks "Large document" L635; Read flow L315–318. The stated
gap is that the agent "cannot hold the whole document in view." The full mirror
provides structure and on-demand access, but MCP reads are still context-bounded
slices, so a large document still cannot be held in view. **Change:** reword
Problem 1 to the real benefit (structure and complete reachability without
per-piece requests), or state how whole-document context is achieved.

## 🟢 Nit

### 19. Structural **[structural]**

*   ASCII diagram right border is one column out of alignment (L184–202): borders
    are 74 wide, interior lines 75.
*   Horizontal rule before `## Non-Functional Requirements` (L589) makes required
    sections read as an appendix; drop it or use rules consistently.
*   `## The Problem` and `## Technical Plan (Architecture)` diverge from the
    standard's "Problem Statement" and "Proposed Architecture".
*   `**Task.**`, `**Read.**`, `**Write.**` act as sub-headings but are bold
    paragraphs.
*   Open Questions still lists "Mirror refresh policy" wholesale though staleness
    is now specified; narrow it to the residual bound.
*   `## Decisions` duplicates commitments already in Goals and Non-Goals; give
    each claim one home.

### 20. Style **[style]**

*   `MCP` never expanded (first use L54).
*   Terminology drift: "complete local copy", "local copy", "local model",
    "local mirror". Standardize on "local mirror".
*   Passive constructions hide the actor (L89–90, L235–236, L274–275, L613).
*   "goal fact" is internal shorthand (L23).
*   "canonical" used without a gloss (L126, L180, L187, L494, L582).
*   "earns its place" is a judgment (L243).
*   "some style updates" is unverifiable (L304).
*   "the expensive work" survives (L505).
*   "the honest fallback" is an editorial judgment (L666).
*   "as soon as anyone edits the Doc" is absolute (L67).
*   Additional Resources use machine-specific absolute paths (L640–656); prefer
    repo-relative with a stated base.

### 21. Additional design nits **[design]**

*   `createComment` on `DocumentHost` (L449) is dead in v1 (publish cut); drop it
    or note it is for the deferred slice.
*   Additional Resources labels `/Users/andrei.matei/projects/goals/ldocs/` "the
    parked own-format editor", but the editor is at
    `/Users/andrei.matei/projects/ldocs/`.
*   "local broker" (L199) versus "stdio MCP shim" (L246) terminology drift.
*   Audit rotation "configured size bound" states no default.
*   `suggestionsViewMode` value unstated; writes need indexes from a read, so
    state `SUGGESTIONS_INLINE`.
*   Alternative F is a reuse decision, not a full alternative; label it.
*   Two Additional Resources entries are thinner than their labels imply.

## Reviewer confidence notes

*   **egm-design:** Findings 4 and 1 rest on the published Docs API reference,
    verified. Did not re-audit the plan section or exercise the APIs live.
*   **egm-structural:** No new structural defects beyond the diagram width and
    separator placement. Did not check East-Asian glyph widths.
*   **egm-style:** No blockers or majors. Did not verify whether the linked
    `goals/` documents define "canonical"; the spec now defines "parked editor"
    inline.
