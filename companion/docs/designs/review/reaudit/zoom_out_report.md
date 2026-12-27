# Zoom Out Report (Re-audit) — Stage 5

*   **Target:** `ldocs/companion/docs/designs/companion.md` (896 lines, revised)
*   **Reviewer:** egm-zoom-out
*   **Standard:** Zoom Out Standard
*   **Date:** 2026-11-21
*   **Note:** re-audit after the revision pass. First-pass reports and
    `goldfish_review_report.md` were used as context.

## Verification of accepted fixes

Most accepted fixes hold. Confirmed:

*   Prior architecture adopted as a delta (Prior art §205–223, Interfaces
    §390–491).
*   Mode-escalation boundary stated with residual risk (Goals §94–96, Credential
    boundary §342–349, Risks §628).
*   Publish cut to Future Improvements (§103–104, §664–667).
*   Token Goal demoted to a one-off comparison (§351–359; no token Goal in
    §79–96).
*   Local proposal model removed (no `proposals.ts`).
*   Write path fetches the revision, re-anchors, uses `requiredRevisionId`, re-reads
    only for structural edits, and defines partial failure (§320–340).
*   Risks register present (§624–636).
*   Staleness surfaced (§287–289).
*   Decisions note added (§124–145).
*   Alternatives E, F, and G corrected (§559–587).
*   Dependencies completed and the `boundaries.test.ts` Modify item added (items
    1, 10, 13).
*   tsconfig split fixed (items 2–3).
*   Additional Resources made absolute (§640–656).
*   `companion/design_draft.md` is gone (verified on disk).

## 🔴 Blocker

None. The root problem, context sufficiency, and the major architectural cuts are
sound.

## 🟡 Major

### M1. Plan file paths drop the `companion/` prefix and collide with the parked editor

*   **Scope:** Detailed Implementation Plan, items 14–52 (lines 730–843) versus
    items 1–13 (lines 692–726).
*   **Flaw:** Items 1–13 use explicit `companion/` prefixes for new files and bare
    paths for root modifications. Items 14–52 then use bare paths such as
    `src/core/document-host.ts` and `tests/core/policy.test.ts`, which read under
    the same convention resolve to `ldocs/src/core/...` — inside the parked
    editor's tree. Creating those directories there also fails the root test
    `uses only approved top-level source boundaries` (`boundaries.test.ts:41–42`,
    allowed set `adapters|client|domain|server`).
*   **Change:** Prefix every companion Create/Modify path in items 14–52 with
    `companion/`, or state one base directory for the whole list.

### M2. Item 10 and item 43 name the same file, one Modify and one Create

*   **Scope:** item 10 (lines 718–720) and item 43 (lines 820–821).
*   **Flaw:** Both are `tests/architecture/boundaries.test.ts`. Item 10 modifies
    the root test; item 43 is the companion's own test. The entries contradict.
*   **Change:** Qualify item 43 as
    `companion/tests/architecture/core-boundaries.test.ts`, and keep item 10 at
    the repo root.

### M3. Slice 1 depends on a type created in Slice 2

*   **Scope:** items 14, 16, 44 versus item 53.
*   **Flaw:** Slice 1 creates `core/policy.ts` (the mode-by-operation matrix) and
    `core/document-host.ts`, whose `applyOperation` takes an `Operation` — but the
    `Operation` union is created in Slice 2 item 53. Slice 1's policy test also
    asserts on `create-tab` and `create-named-range`, which are Slice 2
    operations. Slice 1 cannot build or pass on its own.
*   **Change:** Move the `Operation` union into Slice 1 alongside
    `document-host.ts` and `policy.ts`, leaving only per-operation validation in
    Slice 2, or move the `create-tab` and `create-named-range` assertions into
    Slice 2.

### M4. The Drive client is promised but has no file in the plan

*   **Scope:** component 3 (lines 238–240), Repository layout (line 381),
    `DocumentHost` (lines 449–452), plan items 18–21.
*   **Flaw:** Component 3 and the layout say the adapter is two clients, a Docs
    client and a Drive client, but the plan creates only `auth.ts`,
    `docs-client.ts`, `convert.ts`, and `host.ts`. `DocumentHost` requires
    `createComment`, `reply`, `resolve`, and `listComments`, which are Drive calls,
    and the module that implements them is unassigned.
*   **Change:** Add `companion/src/google/drive-client.ts` to Slice 1, or state
    that `host.ts` owns the Drive comment calls and drop the "two clients"
    wording.

### M5. "Distinct engineer action" is the mode-escalation mitigation and is never defined

*   **Scope:** lines 468, 474, 605, 628.
*   **Flaw:** The Risks register and the security section rest the mode-escalation
    defense on "the mode route requires a distinct engineer action," but no
    section defines that action. Since the per-install secret is agent-readable, a
    distinct HTTP call the agent can also make is not a boundary. As written the
    mitigation is unverifiable, and it reads as enforcement while the honest
    statement (same-user trust boundary) says it is not.
*   **Change:** Either define the mechanism concretely (a second credential never
    written to `install.json`, entered in the panel, with a test that an agent
    token cannot call the mode route), or delete "distinct engineer action" and
    state plainly in Risks that the mode route is protected by the same
    agent-readable secret and the escalation is accepted, not defended.

## 🟢 Nit

*   **N1. `MCP` is never expanded.** First use line 199. Every other acronym was
    expanded; add "MCP (Model Context Protocol)".
*   **N2. `createComment` on `DocumentHost` is dead in v1.** Line 449. Publishing
    is cut and private comments are local-only, so nothing calls the Google
    `createComment`. Drop it, or add one line saying it exists for the deferred
    publish slice.
*   **N3. "Adapted from `bin/gdocs-mcp/src/auth.ts`" overstates the reuse.** Item
    18 versus Alternative F. `auth.ts` implements OAuth2-interactive and
    service-account JSON with scope `drive.file`; there is no ADC adapter to adapt.
    Reword to "structural reference only".
*   **N4. "local broker" versus "stdio MCP shim" terminology drift.** Diagram line
    199 versus component 5 line 246–250. Pick one term.
*   **N5. Verification Plan is redundant.** Lines 888–890. `pnpm verify` already
    runs `lint`, `typecheck`, `test`, `format:check`, and `test:runtime`. List
    `pnpm verify` and drop the duplicated three.
*   **N6. Slice 3's gate is partly delivered in Slice 1.** Slice 3 gate (868–869)
    versus item 40 (811–812). Slice 1's `App.tsx` already includes a staleness
    indicator. Narrow Slice 3's gate to the activity feed, or move the staleness
    indicator wholly into Slice 3.

## Reviewer's note on confidence

The reviewer did not verify every Google API field name against the live Docs and
Drive API, nor line-audit `bin/gdocs-mcp/src/tools` or `apix-skills/`. Risk: the
plan's slice-ordering and path-base defects (M1–M3) are the ones an implementer
hits first; executed from the file list literally, the plan would create a `core/`
package inside the parked editor and fail the root boundary test before any
companion code runs.
