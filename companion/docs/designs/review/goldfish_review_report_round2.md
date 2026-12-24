# Goldfish Annotated Review Report (Re-audit Round 2)

**Target:** `ldocs/companion/docs/designs/companion.md` (full file)
**Status:** resolved
**Date:** 2026-11-22

Findings from the five re-audit stage reports, de-duplicated into 22 fix items.

Categorization: 21 PROPOSE FIX, 1 CONTEST.

## 🔴 Blocker

### R1. Slice 1 cannot build — move the `Operation` union into Slice 1 [readiness, zoom-out, comprehension] — Severity: High

*   **Scope:** plan items 14, 16, 21, 44 versus item 53; Interfaces `Operations`.
*   **Discrepancy:** `DocumentHost.applyOperation`, `checkGrant`, and the policy tests consume `Operation`, which the plan declares a Slice 2 deliverable, so Slice 1 cannot build or pass alone.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The Phasing requirement needs each slice buildable. The union is a type, not a feature, so moving it earlier costs nothing.
*   **Proposed Edit:** Make `companion/src/core/operations.ts` a Slice 1 item holding the union, `Mark`, and `FormattingPolicy` (types only). Item 53 becomes "add per-operation validation rules to `operations.ts`" in Slice 2. Move the `create-tab` and `create-named-range` assertions of item 44 into Slice 2.

### R2. State a path base for the plan [readiness, codebase, style] — Severity: High

*   **Scope:** plan intro L681–683; items 14–64.
*   **Discrepancy:** Items 1–13 prefix new files with `companion/`; from item 14 the prefix disappears, so bare `src/core/...` reads as inside the parked editor and fails the root boundary test.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** One stated convention fixes every item at once.
*   **Proposed Edit:** Add to the plan intro: "All paths from item 14 onward are relative to `companion/`. Items 1–13 mix the repository root and `companion/` explicitly."

### R3. Define `Mark` and the `FormattingPolicy` variants [readiness, comprehension] — Severity: High

*   **Scope:** Interfaces `Operations` L409–422; items 16, 21, 53.
*   **Discrepancy:** `Mark` is used twice and never defined, so `format` and the `updateTextStyle` mapping cannot be written.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** One-line definitions close the gap.
*   **Proposed Edit:** Add `type Mark = { bold?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean; fontFamily?: string; fontSize?: number; foregroundColor?: string; backgroundColor?: string; link?: string }`, and one line each for `match-previous`, `match-next`, and `namedStyle`.

### R4. Add `status` to `Reference`; drop `snapshotHash` [readiness, comprehension, critic, zoom-out] — Severity: High

*   **Scope:** design L278–285; Interfaces `Reference` L399–407; item 25.
*   **Discrepancy:** The anchor algorithm's terminal state is `orphaned`, but `Reference` has no field to hold it, and the design promises to surface it.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The status field is required by the algorithm the design already specifies. `snapshotHash` has no consumer because re-anchoring uses quoted text plus context, so dropping it is a simplification.
*   **Proposed Edit:** Add `status: "attached" | "remapped" | "orphaned"` to `Reference`, note it is anchor-only, and state that `Reference` replaces the prior `ReviewAnchor`. Drop `snapshotHash`.

## 🟡 Major

### R5. Resolve the duplicate `boundaries.test.ts` path [readiness, codebase, style] — Severity: Medium

Items 10 and 43. **AI Suggestion:** PROPOSE FIX. **Justification:** Two files, one string. **Proposed Edit:** Keep item 10 as the repository-root path; write item 43 as `companion/tests/architecture/core-boundaries.test.ts`.

### R6. Scope v1 comments to private-local and remove the Google comment surface [zoom-out, readiness] — Severity: Medium

*   **Scope:** component 3, Repository layout, `DocumentHost` L440–458, item 29, item 31, tools `reply_to_thread`/`resolve_thread`.
*   **Discrepancy:** Component 3 and the layout promise a Drive client that the plan never creates, while `DocumentHost` requires four Google comment methods. Publishing is cut, so the create path is dead, and the read/reply/resolve path is only partly in scope.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Cutting publish already removed the reason to write to Google. Scoping v1 to private-local threads makes the comment story one coherent thing, and deletes the Drive client, four host methods, and two types at once.
*   **Proposed Edit:** Component 3 becomes "the Docs client". Remove the Drive client and all Google comment methods from `DocumentHost`. `reply_to_thread` and `resolve_thread` operate on local threads through the daemon's thread store. Move Google comment read, reply, and resolve to Future Improvements with publish, and drop "refresh Google comments" from item 29.

### R7. Define `ReadResult` and `ApplyResult` [readiness, comprehension] — Severity: Medium

Interfaces `Document host`. **AI Suggestion:** PROPOSE FIX. **Justification:** The write path depends on them. **Proposed Edit:** Define `ReadResult` (text, reference, revision, refreshedAt) and `ApplyResult` (`ok`, `revisionId`, `commentUpdateState`, `suggestionResponses`). Dropping the comment methods (R6) removes `CommentRef` and `RemoteComment`.

### R8. Define `checkGrant`'s input domain [readiness, comprehension, critic] — Severity: Medium

Matrix L426–434 versus the union and tool names. **AI Suggestion:** PROPOSE FIX. **Justification:** The matrix's comment actions are not members of `Operation`, so the function's domain is undefined. **Proposed Edit:** Define `type Action = { kind: "operation"; operation: Operation } | { kind: "comment" } | { kind: "reply" } | { kind: "resolve" }` and `checkGrant(mode, action)`, and align the matrix rows with the tool names.

### R9. Enumerate the Slice 1 MCP tool subset [readiness, codebase] — Severity: Medium

Item 35 says "the resources and tools from Interfaces", but three tools need Slice 2 backends. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Slice 1 registers the read resources and the local-thread tools; Slice 2 adds `list_tasks`, `propose_edit`, and `apply_edit`.

### R10. Define the panel interface [readiness] — Severity: Medium

Items 39–42. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** List the `api.ts` method names (one per delta route plus the SSE subscription) and each component's props.

### R11. Define the companion-only persisted schemas [readiness, comprehension] — Severity: Medium

`agents.json`, `audit.ndjson`, `install.json`. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Add a typed shape for `agents.json`, one line for the `audit.ndjson` record (fields are already in design L255–258), and `install.json` as `{ secret, port }`. Correct the deferral claim to name only the files genuinely shared with the prior document.

### R12. Define session, token, and the connection-metadata file [readiness] — Severity: Medium

Items 27, 33, 36. **AI Suggestion:** PROPOSE FIX. **Justification:** A second auth mechanism is introduced without a definition. **Proposed Edit:** Define session versus registration versus token in one line, give the token format and lifetime, name the metadata file, and state its fields. If `agentId` plus the per-install secret suffices, drop `sessions.ts`.

### R13. Enumerate the companion-new SSE event payloads [readiness] — Severity: Medium

Item 32, item 39. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** List `task`, `agent`, and `mirror-refresh` with their payload fields.

### R14. Define pairing in one line [readiness, comprehension, critic] — Severity: Medium

Items 8, 29, 52. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Item 29: "pair = `POST /api/v1/documents/open { url }`, which fetches the Doc and writes `manifest.json`."

### R15. List the `Operation` validation rules [readiness] — Severity: Medium

Item 53. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Add the rules next to the union (`startIndex < endIndex`, non-empty text, non-empty marks, `create-tab` title non-empty).

### R16. Add the delta-route request and response bodies [readiness] — Severity: Medium

Items 30–32. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Add request and response schemas and status codes for the five delta routes.

### R17. State `suggestionsViewMode: "SUGGESTIONS_INLINE"` [readiness, style] — Severity: Medium

Item 19. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Name the value.

### R18. Correct the `auth.ts` reuse claim [readiness, codebase, zoom-out] — Severity: Medium

Item 18, Alternative F. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** State the ADC adapter as new work and cite `auth.ts` only as source material for the OAuth and service-account path.

### R19. Pin dependency versions and resolve the zod conflict [codebase] — Severity: Medium

Item 1. **AI Suggestion:** PROPOSE FIX. **Justification:** `ldocs` pins zod v4 while `gdocs-mcp` and the MCP SDK peer on zod v3, and the plan uses zod in both the MCP server and the routes. **Proposed Edit:** Pin each dependency; align shared ones to the root `package.json`; state the MCP SDK version and its zod peer requirement, and the zod major the companion uses.

### R20. Add the E2E fixture and correct the daemon-start claim [codebase] — Severity: Medium

Item 6 and the target list. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Add `companion/tests/e2e/fixtures.ts` and a runtime helper, or specify a Playwright `webServer` or global setup. Correct item 6, which currently attributes the start to the Playwright config.

### R21. Fix the Vite root and `index.html` location [codebase] — Severity: Medium

Items 4 and 37. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** State the Vite `root` and put `index.html` at that root, matching the editor's pattern.

### R22. Reconcile `convert.ts` and `reference-index.ts` [style] — Severity: Medium

Items 20 and 24. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Reword item 20 to describe conversion helpers and drop "into the reference index".

### R23. Enumerate the forbidden "browser code" [style, codebase] — Severity: Medium

Items 7 and 43. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** List the forbidden specifiers (`react`, `react-dom`, `src/ui/**`) or the exact path pattern.

### R24. Configure the audit rotation bound [style] — Severity: Medium

Item 64 versus item 26. **AI Suggestion:** PROPOSE FIX. **Proposed Edit:** Add `auditMaxBytes` with a default to item 26 and reference it by name in item 64.

## 🟢 Nit

### R25. Apply the style and consistency pass [style, zoom-out] — Severity: Low

*   **AI Suggestion:** PROPOSE FIX
*   **Proposed Edit:** Apply the collected nits: reduce the root gate to `pnpm verify`; drop the no-op `.prettierignore` item; move the staleness indicator wholly into Slice 3 or narrow its gate; state that item 58 is the default-suite proxy for Slice 2's gate; name one source for the tool list; add the `reopen` route or drop it; pin versions in item 1; resolve "(engineer action)" with R26; state the default port; add one line on `bin/gdocs-mcp/src/convert/` not being reused; use the absolute prior-architecture path; normalize mode hyphenation and the `suggestionsViewMode` spelling; rename "orphan recovery" to "orphan marking"; call `LDOCS_COMPANION_FAKE_HOST` an env var and state its value; replace topic labels with exported names or Interfaces citations; and fix the wording nits ("shape" to "type", name the `0600` mode, "so the editor's gate still passes", dedupe the credentials note).

### R26. Remove "distinct engineer action"; state the escalation is accepted [zoom-out, critic, readiness] — Severity: Medium

*   **Scope:** L468, L474, L605, L628; item 30.
*   **Discrepancy:** The per-install secret is agent-readable, so an undefined engineer action the agent could also perform is not a boundary.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The zoom-out stage explicitly rejected building a second credential as theatre a same-user agent can defeat. Deleting the phrase and recording the residual risk is honest and smaller.
*   **Proposed Edit:** Delete "distinct engineer action" everywhere. State that the mode route is protected by the same agent-readable secret, and keep the residual risk in the Risks register.

### R27. Reword Problem 1 to the real benefit [zoom-out, critic] — Severity: Medium

*   **Scope:** The Problem L36–39; Risks "Large document".
*   **Discrepancy:** The stated gap is that the agent cannot hold the whole document in view, but MCP reads are context-bounded slices, so a large document still does not fit.
*   **AI Suggestion:** PROPOSE FIX
*   **Proposed Edit:** Reword Problem 1 to "structure and complete reachability without per-piece requests", and keep the context-limit risk in the Risks register.

### R28. Keep tasking but mark it as the one non-root subsystem [zoom-out] — Severity: Medium

*   **Scope:** Request flows "Task"; plan items 54–59.
*   **Discrepancy:** Tasking closes none of the three stated gaps and is the largest remaining YAGNI surface.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The user deliberately chose panel tasking, so cutting it would reverse an accepted decision. The zoom-out stage offered "keep and state plainly" as an alternative, which is the honest option.
*   **Proposed Edit:** Add one line to Request flows: "Tasking is the one subsystem that does not close a gap in The Problem; it is included in v1 because the panel is where the engineer assigns work, and it is a queue the agent drains."

### R29. State that `DocumentHost` is Google-shaped and the invariant covers imports only [zoom-out, critic, comprehension] — Severity: Low

*   **AI Suggestion:** PROPOSE FIX (with one CONTEST)
*   **Justification:** The zoom-out stage showed that adding a provider-neutral mapping layer would contradict the prior art, which explicitly rejects one. The smaller fix is wording. **CONTEST** the comprehension and critic proposal to move `writeMode` and the response fields behind the adapter.
*   **Proposed Edit:** Add one line to Components 4: "The core invariant covers imports, not vocabulary; the reference and operation model is intentionally Google-shaped for now."

## Summary

*   **PROPOSE FIX:** 21 items (R1–R28 plus R29's wording fix).
*   **CONTEST:** 1 sub-item (the provider-neutral `DocumentHost` refactor inside R29).
*   **Remaining unaddressed:** none; every re-audit finding maps to a fix item or a contest.
