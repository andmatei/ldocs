# Goldfish Annotated Review Report

**Target:** `ldocs/companion/docs/designs/companion.md` (full file)
**Status:** resolved
**Date:** 2026-11-21

Findings from the five stage reports, de-duplicated and consolidated into 23
coherent fix items. Each item names the reviewers that raised it.

Categorization: 21 PROPOSE FIX, 2 CONTEST.

## 🔴 Blocker

### F1. Adopt the prior architecture; reduce the plan to a delta [zoom-out, comprehension, readiness, codebase] — Severity: High

*   **Affected Scope:** Document mirror, MCP transport, routes, anchors, auth, and the whole Detailed Implementation Plan.
*   **Discrepancy:** The design re-derives a stack that `goals/local-google-docs-agent/architecture.md` already specifies (bundle layout, anchor model, refresh model, route list, MCP URIs, credential boundary). The plan is then a 65-file inventory with no signatures or schemas, which the readiness reviewers call unimplementable.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Specifying only the delta (modes, write path, native suggestions, audit) is far less work than re-specifying the shared parts, and it removes the "no schemas" blocker at the same time.
*   **Proposed Edit:**
    *   Location: Technical Plan and Detailed Implementation Plan.
    *   Change: Add a "Prior art and what is new" note naming `goals/local-google-docs-agent/architecture.md` by absolute path as the source for the bundle, anchors, refresh, routes, MCP, and auth. Rewrite the Detailed Implementation Plan to list only the delta files plus the specific modules the companion owns, each with its exported names, signatures, and field types. Add a compact "Interfaces" subsection covering the operation union, the mode x operation matrix, `DocumentHost`, the HTTP routes, and the MCP resources and tools.

### F2. Fix the mode-escalation trust boundary [design, zoom-out] — Severity: High

*   **Affected Scope:** Components, Credential boundary, Security, Goals.
*   **Discrepancy:** The per-install secret protects the set-mode route and is a file the agents can read, so an agent can promote itself to Author. Separately, ADC in `$HOME` is agent-readable, so "no credential ever reaches an agent process" is unenforceable as stated.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** On a single-user machine with same-user agents, credential separation the agent can bypass is fake assurance. The honest fix is to state the boundary and record the residual risk, and to scope the agent token to agent capabilities.
*   **Proposed Edit:**
    *   Location: Credential boundary and Goals.
    *   Change: State that the engineer and the agents run as the same OS user, so the per-install secret and the ADC file are readable by an agent. Reword the Goal to "the daemon never transmits the token to agents." Require the set-mode route to take a distinct engineer action and note the residual risk in the Risks register.

### F3. Cut addressed-comment tasking; panel tasking is a pollable queue [design, comprehension, zoom-out] — Severity: High

*   **Affected Scope:** Request flows "Task", Non-Goals, CUJ 1, `core/tasks.ts`, `daemon/sessions.ts`.
*   **Discrepancy:** A stdio MCP shim cannot push work into a running agent, so "the daemon routes the task to the agent's session" is not implementable. Addressed-comment tasking also requires polling, which is a stated non-goal.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The engineer is already in a terminal with their agent. Removing addressed-comment tasking removes the routing, idempotency, and comment-detection machinery rather than adding it.
*   **Proposed Edit:**
    *   Location: Request flows, Non-Goals, CUJ 1.
    *   Change: Remove the addressed-comment entry point. Define panel tasking as a queue the agent drains through a `list_tasks` (or blocking `next_task`) MCP tool, and state the surfacing and acknowledgement semantics.

### F4. Cut Google publish from v1 [design, zoom-out] — Severity: High

*   **Affected Scope:** CUJ 4, Publish flow, `google/drive-client.ts`.
*   **Discrepancy:** Google does not render Drive-API comments anchored to Docs content; they appear unanchored, and a `quotedFileContent` without an anchor can render as "Original content deleted." The two publish branches are therefore not distinct, and prior facts gate this behind a live proof.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Private threads stay local, which already satisfies the privacy goal and the Reviewer default. Publishing is an unproven API capability and belongs in a later slice.
*   **Proposed Edit:**
    *   Location: CUJ 4, Publish flow, Detailed Implementation Plan.
    *   Change: Move publish to Future Improvements, gated on a live spike. State that v1 keeps private threads local.

### F5. Demote the token Goal to a hypothesis; cut the harness to a one-off comparison [zoom-out, design, comprehension, readiness] — Severity: High

*   **Affected Scope:** Goals, Token benchmark, `benchmarks/*`, Verification Plan.
*   **Discrepancy:** The benchmark is "a report, not a pass-or-fail assertion," the cost source is unknown, and the task set and attribution are open questions, yet "spends fewer tokens" is a Goal. The three-file harness with a four-way attribution engine is speculative infrastructure.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The reviewer positions split: some would specify the harness, the intermediate zoom-out would cut it. A one-off manual comparison preserves the user's intent to measure without building a maintained two-stack runner.
*   **Proposed Edit:**
    *   Location: Goals, Token benchmark, plan items 52-54, Verification Plan.
    *   Change: Remove "spends fewer tokens" as a Goal and record it as a hypothesis to be measured. Replace the three benchmark files with a documented one-off comparison procedure.

### F6. Cut the local proposal model; Google's suggestion is the source of truth [zoom-out, design] — Severity: High

*   **Affected Scope:** Component 4, `core/proposals.ts`, `ProposalQueue.tsx`, CUJ 2.
*   **Discrepancy:** In suggestion mode the proposal already exists as a native Google suggestion, which contradicts the design's own "no second document model to keep in sync" claim.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Keeping a local proposal lifecycle for suggestions is a second model to reconcile. Keep a local lifecycle only for private reviewer threads, which do not exist in Google until published.
*   **Proposed Edit:**
    *   Location: Components, Detailed Implementation Plan.
    *   Change: Delete `core/proposals.ts` and the proposal half of the panel queue. Read suggestions from the Docs client. Rename what remains to a private-thread model.

### F7. Write path: rely on `requiredRevisionId`; make the re-read a diagnostic [zoom-out, design, readiness] — Severity: High

*   **Affected Scope:** Goals, component 7, Write flow, `daemon/write-queue.ts`.
*   **Discrepancy:** `writeControl.requiredRevisionId` already gives atomic optimistic concurrency. The mandatory serialized queue plus a post-write re-read on every write duplicates that guarantee. The flow also never says where the verified revision comes from, and it ignores partial failures reported by `commentUpdateState` and `suggestionResponses`.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Simpler and still correct: the daemon fetches the current revision at write time, re-anchors against it, and sets `requiredRevisionId` to it. Keep a trivial per-document mutex if concurrent agents are real.
*   **Proposed Edit:**
    *   Location: Goals, Write flow, plan item 32.
    *   Change: State the revision source. Make the post-write re-read a diagnostic for structural author-mode edits only. Make `commentUpdateState` and `suggestionResponses` part of the success criteria and define the partial-failure outcome.

### F8. Add Risks and Mitigations [design, structural, zoom-out] — Severity: High

*   **Affected Scope:** Non-Functional Requirements.
*   **Discrepancy:** The Feature Spec Standard requires failure modes, security implications, scalability limits, and mitigations. The document has none.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Required by the standard, and the prior HIGH risks (comment-anchor fidelity, sidecar durability, stale anchors, local data sensitivity) were dropped rather than carried forward.
*   **Proposed Edit:**
    *   Location: after Alternatives Considered.
    *   Change: Add a short `## Risks & Mitigations` register: one row each for Google rate limits, partial batch failures, token expiry mid-session, mirror corruption, anchor ambiguity, agent privilege escalation, and stale mirror.

## 🟡 Major

### F9. Surface mirror staleness [design, zoom-out] — Severity: Medium

*   **Affected Scope:** Open Questions, Document mirror, Performance.
*   **Discrepancy:** Reads are served from the mirror, polling is a non-goal, and no staleness signal exists, so the agent reasons over stale content with no warning — the failure the design claims to fix.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The prior architecture already resolved this with an explicit refresh and a timestamp.
*   **Proposed Edit:**
    *   Location: Document mirror and Performance.
    *   Change: Add a refresh timestamp to `manifest.json` and a staleness indicator in the panel and on MCP reads. Do not add a poller.

### F10. Add a Decisions note and trim Open Questions [zoom-out, design, structural] — Severity: Medium

*   **Affected Scope:** Open Questions.
*   **Discrepancy:** Transport, default mode, and write-conflict handling are decided in the body but still listed as open; token attribution is both a Goal and an open question.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** A reader cannot tell what is actually undecided.
*   **Proposed Edit:**
    *   Location: Open Questions.
    *   Change: Add a Decisions note for the resolved items. Keep only mirror-refresh policy, distribution, and the benchmark definition open.

### F11. Reframe `DocumentHost` as a test seam; state the model is Google-shaped [zoom-out, design] — Severity: Medium

*   **Affected Scope:** Component 4, reference model, Non-Goals, Future Improvements.
*   **Discrepancy:** The interface is justified partly by a speculative second host, and the core's reference model is defined in Google terms, so it is not provider-neutral.
*   **AI Suggestion:** PROPOSE FIX (with one CONTEST)
*   **Justification:** The interface earns its place as a test seam now. The reference model is Google-shaped for now, and saying so is honest. The "local document host" stays in Future Improvements because the user explicitly wants that option open.
*   **Proposed Edit:**
    *   Location: Component 4, Overview, Non-Goals, Future Improvements.
    *   Change: Justify the interface by the test seam. State that the reference model is Google-shaped for now. CONTEST the deletion of the "local document host" future item; keep it, reframed as an extension point.

### F12. Correct Alternatives: gdocs-mcp reuse, Plannotator, transport reversal [design, zoom-out] — Severity: Medium

*   **Affected Scope:** Alternatives Considered.
*   **Discrepancy:** The reuse alternative for `bin/gdocs-mcp` is absent; Alternative F's Plannotator rejection is wrong against the workbench plan; Alternative E reverses the recorded "native messaging now" decision without saying so.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The standard requires viable alternatives to be shown and rejected for specific reasons. The reuse is partial: `auth.ts` and the MCP wiring are reusable, but `drive.ts`'s whole-document replacement is the model the prior art rejects because it detaches anchors.
*   **Proposed Edit:**
    *   Location: Alternatives Considered.
    *   Change: Add an alternative for seeding from `bin/gdocs-mcp` with the reuse split above. Correct Alternative F. Add one line to Alternative E explaining the transport reversal.

### F13. Fix the repo breakage the plan would cause [readiness, codebase, style] — Severity: Medium

*   **Affected Scope:** plan items 1-6, Verification Plan.
*   **Discrepancy:** Adding `packages: ["companion"]` fails `tests/architecture/boundaries.test.ts`, and the dependency list omits `@fastify/vite`, `tsx`, the type packages, and the ESLint baseline, so the build and lint fail. Prettier and the root gate are unaddressed.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** These are concrete breakages an implementer would hit immediately.
*   **Proposed Edit:**
    *   Location: plan items 1, 6, 12, and the Verification Plan.
    *   Change: Add `tests/architecture/boundaries.test.ts` (Modify) and the new assertion. Complete the dependency list. Add a root `pnpm verify` gate and the companion `format`/`format:check` scripts.

### F14. Restructure the plan into three tagged slices; remove the merge hedge [readiness, style, codebase] — Severity: Medium

*   **Affected Scope:** Detailed Implementation Plan intro and file list.
*   **Discrepancy:** The slices are declared but no file is tagged with one, and "may be merged during implementation" hands structural choices to the implementer.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The Zero-Decision Rule and the Phasing requirement both demand explicit slice membership.
*   **Proposed Edit:**
    *   Location: Detailed Implementation Plan.
    *   Change: Delete the hedge. Group the file list under Slice 1, Slice 2, and Slice 3, and state the testable end state of each.

### F15. Add an architecture test for the core invariant [readiness, codebase] — Severity: Medium

*   **Affected Scope:** `companion/vitest.config.ts`, tests.
*   **Discrepancy:** The design's central constraint ("the agent core has no Google or Chrome imports") is untested, though the editor enforces the same pattern.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Without it, `core/` importing `google/` goes undetected.
*   **Proposed Edit:**
    *   Location: Tests and the ESLint config.
    *   Change: Add `tests/architecture/boundaries.test.ts` and an ESLint rule restricting `src/core/**` from importing `google/`, `daemon/`, `mcp/`, and browser code.

### F16. Fix the tsconfig split and the no-op items [readiness, codebase, style] — Severity: Medium

*   **Affected Scope:** plan items 3, 4, 7, 8.
*   **Discrepancy:** Item 7 says one project for browser and Node code, then item 8 creates a Node-only project. `moduleResolution` is attributed to `tsconfig.base.json` but lives in `tsconfig.json`. The `.gitignore` item is a no-op, and `tsconfig.json` is listed as Modify with no change.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Factual corrections.
*   **Proposed Edit:**
    *   Location: plan items 3, 4, 7, 8.
    *   Change: Make item 7 browser and UI only and item 8 the Node project. Point `moduleResolution` at `tsconfig.json`. Drop the `.gitignore` item and the no-op `tsconfig.json` item.

### F17. State the benchmark baseline path and credential mechanism [codebase] — Severity: Medium

*   **Affected Scope:** plan items 21, 53.
*   **Discrepancy:** `gdocs-mcp` lives outside the repo, uses npm, and is not a dependency, so the benchmark cannot reach it. The credential adapter also does not match `gdocs-mcp/src/auth.ts`, which uses OAuth2 and service-account JSON, not gcloud ADC.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Both are concrete mismatches, though F5 may remove the harness entirely.
*   **Proposed Edit:**
    *   Location: plan items 21, 53.
    *   Change: If the comparison survives F5, state the path and invocation and the credential mechanism. Otherwise, this item is closed by F5.

### F18. Define load-bearing jargon and expand acronyms [design, style, comprehension, zoom-out] — Severity: Medium

*   **Affected Scope:** whole document.
*   **Discrepancy:** "parked editor", "M0 setup", "DRI", "grant", and "session" are load-bearing but undefined; CUJ, SSE, MCP, NDJSON, CRDT, CORS, and ADC are unexpanded.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Context sufficiency is a prerequisite for review.
*   **Proposed Edit:**
    *   Location: first use of each term.
    *   Change: Define each term in one line and expand each acronym on first use.

### F19. Make Additional Resources resolvable [comprehension, design, zoom-out] — Severity: Medium

*   **Affected Scope:** Additional Resources.
*   **Discrepancy:** `goals/*`, `bin/gdocs-mcp`, and `apix-skills/*` are given without a base root and do not resolve from the repo. `goals/local-agent-doc-workbench` is missing.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Several entries are load-bearing for definitions.
*   **Proposed Edit:**
    *   Location: Additional Resources.
    *   Change: Use absolute paths. Add `goals/local-agent-doc-workbench`.

### F20. Style pass: remove subjective and unmeasurable language [style, readiness] — Severity: Low

*   **Affected Scope:** lines 20, 29-30, 50, 59, 94-95, 339, 367-369, 376, 403-404, 429, 602.
*   **Discrepancy:** "expensive and lossy", "the most expensive parts", "makes slices honest", "Honest attribution", "shallow and constraining", "additive", "honestly", "the moment anyone edits the Doc".
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** The spec should be factual and measurable.
*   **Proposed Edit:**
    *   Location: as listed.
    *   Change: Replace with the concrete phrasing from the critic report's finding 16 and the style nits.

## 🟢 Nit

### F21. Delete the duplicate design draft [zoom-out, comprehension] — Severity: Low

*   **Affected Scope:** `companion/design_draft.md`.
*   **Discrepancy:** It is byte-identical to `companion/docs/designs/companion.md` and will drift.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** One source of truth.
*   **Proposed Edit:**
    *   Location: `companion/design_draft.md`.
    *   Change: Delete it.

### F22. Two products in one repo with configs copied [zoom-out] — Severity: Low

*   **Affected Scope:** Component 1, Repository layout, plan items 1-12.
*   **Discrepancy:** The companion copies the editor's Fastify, Vite, React, ESLint, tsconfig, Playwright, and Vitest setup rather than sharing it.
*   **AI Suggestion:** CONTEST
*   **Justification:** The two products share a repo but not a runtime. Duplicating roughly seven small config files is cheaper than a shared config package, and it keeps the parked editor untouched.
*   **Proposed Edit:** None. The deliberate choice is already stated in component 1.

### F23. The "new standalone repository" prior decision [design, zoom-out] — Severity: Low

*   **Affected Scope:** Overview, Repository layout.
*   **Discrepancy:** A prior accepted fact says the application lives in a new standalone repository; this design places it in `ldocs/`.
*   **AI Suggestion:** CONTEST
*   **Justification:** The user explicitly decided to use the same repository with a `companion/` folder and park the editor. The prior fact is superseded by a later decision.
*   **Proposed Edit:** None. Add one line to Overview recording that the same-repo decision supersedes the earlier standalone-repository fact.

## Summary

*   **PROPOSE FIX:** 21 items.
*   **CONTEST:** 2 items (F22, F23).
*   **Remaining unaddressed:** none; every stage finding maps to a fix item or a contest.
