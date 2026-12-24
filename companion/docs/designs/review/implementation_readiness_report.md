# Implementation Readiness Report — Stage 9

*   **Target:** `ldocs/companion/docs/designs/companion.md` (Detailed Implementation Plan, lines 457–660)
*   **Reviewers:** egm-implementation-readiness, egm-codebase-details, egm-style
*   **Standard:** Implementation Readiness Standard
*   **Date:** 2026-11-21

Consolidated and de-duplicated. Findings raised by more than one reviewer are
marked **[multi]**. The codebase-details reviewer dropped its first connection and
was retried; its findings below are from the successful run.

## 🔴 Blocker

### 1. The plan is a file inventory, not an implementation plan **[readiness, codebase]**

*   **Where:** lines 466–640.
*   **Flaw:** Every entry is one line of intent. There is no function signature,
    type definition, HTTP route, JSON field, or request and response shape. A
    fresh implementer cannot write a line without inventing the design. This is
    the umbrella blocker; findings 4, 5, and the Majors are its instances.
*   **Change:** Add a per-file subsection giving exported names, signatures, and
    field types, plus request and response schemas for routes and tools.

### 2. The workspace change breaks an existing test the plan never mentions **[readiness, codebase, style]**

*   **Where:** lines 470–471; `tests/architecture/boundaries.test.ts:46–54`.
*   **Flaw:** The test `remains a single-package repository` asserts
    `expect(pnpmWorkspace).not.toMatch(/^\s*packages:/m)`. Adding
    `packages: ["companion"]` fails it, and it runs under the default suite, so
    `pnpm verify` goes red. The plan's Verification Plan only runs the companion
    suite, so the breakage slips past.
*   **Change:** Add `tests/architecture/boundaries.test.ts` (Modify) with the new
    assertion and expected member list, and add a root `pnpm verify` to the
    Verification Plan.

### 3. The dependency list is incomplete; the build and lint cannot succeed **[readiness, codebase, style]**

*   **Where:** lines 483–487.
*   **Flaw:** Missing `@fastify/vite` (required by the plan's own `vite.config.ts`
    and daemon), `tsx` (needed by the `dev` script), `@types/node`,
    `@types/react`, `@types/react-dom`, and the ESLint baseline packages
    (`@eslint/js`, `typescript-eslint`, `globals`, and the React and import
    plugins if the boundary rules are mirrored).
*   **Change:** Enumerate the full dependency set, aligned to the root
    `package.json` versions where shared.

### 4. No HTTP API surface **[readiness]**

*   **Where:** lines 563–576.
*   **Flaw:** Five route files are described in prose, with no paths, methods,
    request or response bodies, status codes, or error envelope. The MCP shim,
    the panel client, and the E2E test all consume this API.
*   **Change:** Enumerate every route as `METHOD /path → request → response`,
    following the editor's `/api/v1` convention (`src/server/api/plugin.ts`).

### 5. No MCP resource URIs or tool input schemas **[readiness]**

*   **Where:** lines 580–586.
*   **Flaw:** Resources are named without URIs; tools are named without input
    schemas. It is also unstated how `propose_edit` and `apply_edit` map to the
    six-member operation union: one tool per operation, or one tool with a
    discriminated argument.
*   **Change:** Give each resource a URI template and each tool a zod input
    schema, and state the tool-to-operation mapping.

### 6. The benchmark's token measurement is an unresolved design decision **[readiness]**

*   **Where:** lines 605–614.
*   **Flaw:** Nothing says how tokens are measured, how the `gdocs-mcp` baseline
    is driven, or what the attribution formula is. This is the open question the
    design itself leaves unanswered (lines 121–123). The Stage 8 report already
    recommends cutting the harness.
*   **Change:** Specify the harness fully, or descope the benchmark from the plan.

### 7. The E2E test needs Google credentials but no fake host is specified **[readiness]**

*   **Where:** lines 637–638.
*   **Flaw:** "Pair a fixture document" goes through the real Google adapter. The
    only credential-free path is a fake `DocumentHost`, which the plan never says
    how to inject, so the default suite cannot run in CI.
*   **Change:** State the injection mechanism (a config or env flag that swaps
    `GoogleDocsHost` for a fake reading `tests/fixtures/google-document.json`) and
    name the fixture-to-host wiring.

### 8. The plan explicitly delegates design decisions **[readiness, style, codebase]**

*   **Where:** lines 463–464.
*   **Flaw:** "File granularity below is indicative. Closely related modules …
    may be merged during implementation." This hands structural choices to the
    implementer, which the Zero-Decision Rule forbids.
*   **Change:** Delete the hedge and fix the file list, or decide the merges now
    and list the final set.

## 🟡 Major

### 9. No file-to-slice mapping or checkpoints **[readiness, style, codebase]**

Lines 459–464. The three slices are declared but no file, test, or command is
tagged with its slice, so "each testable before the next starts" is unverifiable.
**Change:** Tag every target file and verification command with its slice and
state the buildable end state after each.

### 10. tsconfig browser and Node split is contradictory **[codebase, style]**

Lines 488–490. Item 7 says one project for browser and Node code; item 8 then
creates a Node-only project. The editor deliberately splits them. **Change:** make
item 7 browser and UI only (mirroring the editor's `tsconfig.json`) and item 8 the
Node project.

### 11. No architecture test for the core's "no Google imports" invariant **[codebase, style]**

Lines 496, 616–640. The design's central constraint (line 23) is untested. The
editor enforces the same pattern in `tests/architecture/boundaries.test.ts` with
ESLint rules. **Change:** Add `tests/architecture/boundaries.test.ts` and an ESLint
rule restricting `src/core/**` from importing `google/`, `daemon/`, `mcp/`, and
browser code.

### 12. The benchmark's baseline stack is not reachable **[codebase]**

Line 607. `gdocs-mcp` lives at `/Users/andrei.matei/projects/bin/gdocs-mcp`,
outside the repo, uses npm, and is not a declared dependency or workspace member.
**Change:** State the exact path and how `run.ts` loads or invokes it.

### 13. The credential mechanism does not match the existing code **[codebase]**

Lines 527–528. `bin/gdocs-mcp/src/auth.ts` implements OAuth2 interactive and
service-account JSON, not gcloud ADC, and `bin/gdocs-mcp/src/config.ts` already
handles credential loading that `daemon/config.ts` duplicates. The plan neither
reuses these nor explains the divergence, which also affects benchmark
comparability. **Change:** Name the mechanism precisely and record the reuse or
replacement decision.

### 14. Policy matrix, operation mapping, reference model, anchor constants, and credential adapter are unspecified **[readiness]**

*   Policy matrix (508–510, 618–619): the mode × operation matrix and the
    grant-check signature, including `create-named-range` in Suggestion mode and
    the error a rejected write returns.
*   Operation-to-`batchUpdate` mapping (511–513, 539–541): no per-operation
    request shape, including `format` and `create-named-range`.
*   Reference model (244–248, 549–550): `structuralPath` encoding, optionality of
    the index fields, and the UTF-16 conversion contract.
*   Anchor algorithm (551–553): context window size, uniqueness definition, and
    ambiguity tie-break.
*   Credential adapter (527–528): `CredentialProvider` signature, ADC scopes, and
    token refresh.

**Change:** Specify each as concrete signatures, constants, and tables.

### 15. Daemon config, sessions, and write queue have no contracts **[readiness]**

Lines 557–562, 575–576. App-data directory resolution per OS, per-install secret
generation and `install.json` shape, agent token format and lifetime, the
connection-metadata file that `mcp/main.ts` reads, and the write-queue
verification criteria are all undefined. **Change:** Specify each as concrete
values and shapes.

### 16. The panel has no interface **[readiness]**

Lines 588–603. No component props, no state model, and no named API client
methods, so it is not derivable which route each control calls. **Change:**
Specify the API client method list and each component's props.

### 17. Serving the panel is missing from the route list **[readiness]**

Lines 493–495, 563–564. The daemon mirrors the editor's one-origin setup, but no
module registers `@fastify/vite` or serves `ui/index.html`; the editor has
`src/server/frontend.ts`. **Change:** Name the module that registers the plugin
and serves the panel.

### 18. Two modules claim ownership of the derived index **[readiness, style]**

Lines 536–538, 549–550. `convert.ts` and `reference-index.ts` both claim to build
the index. **Change:** Assign construction to one file and state the other's input
and output.

### 19. `bundle.ts` and `store.ts` overlap without a boundary **[style]**

Lines 545–548. Which file performs the atomic write is undecided. **Change:** Fix
the split, for example `bundle.ts` for layout and atomic-write primitives,
`store.ts` for typed per-document accessors.

### 20. Partial-failure behavior is undefined **[style]**

Line 533. The client "checks `commentUpdateState` and `suggestionResponses`" but
does not say what happens when a comment or suggestion fails while content
commits. **Change:** State the required behavior (retry, fail the task, or record
in audit).

### 21. The benchmark task set is self-contradictory **[style]**

Lines 607–609. A "fixed task set (for example: …)" leaves the set to the
implementer, yet the Goal depends on a fixed set. **Change:** Replace with the
enumerated, exact task list.

### 22. The opt-in live test has no file **[style]**

Lines 652–656. It is described in prose but appears in no target file. **Change:**
Add the file to the target list, or drop it from the Verification Plan.

### 23. The ESLint baseline is undefined where it matters **[style]**

Line 499. "Same baseline as the editor's" does not say whether the import-boundary
rules that enforce the core invariant are reproduced. **Change:** Enumerate the
rules the companion config must carry.

### 24. Verification Plan ignores the root product **[readiness]**

Lines 642–656. All commands are `pnpm --filter ldocs-companion …`; nothing
verifies the editor's gate still passes after the workspace and ESLint changes.
**Change:** Add root `pnpm lint && pnpm typecheck && pnpm test` as a gate.

### 25. Prettier gate not addressed **[codebase]**

The root `pnpm verify` runs `prettier --check .`, which will check `companion/**`.
No `format` script or `.prettierignore` update is defined. **Change:** Add the
scripts or extend `.prettierignore`.

### 26. Port selection is vague and inconsistent **[style]**

Lines 557–558. "Port selection" conflicts with the OS-assigned port in tests
(498) and the stored port in `install.json` (230). **Change:** State the rule:
fixed default, override mechanism, persisted in `install.json`, OS-assigned only
in tests.

## 🟢 Nit

*   **`.gitignore` change is a no-op** (readiness N1, style L476, codebase 8):
    the root `.gitignore` already ignores `dist/`, `coverage/`, and
    `test-results/` at any depth. Drop item 4.
*   **`tsconfig.json` listed as Modify but says no change is needed** (readiness
    N2, style L474): remove it from the Modify list.
*   **Port env var name unspecified** (readiness N3): the editor uses
    `LDOCS_PORT`; the companion's name and default are not given.
*   **`vitest.config.ts` include glob unspecified** (readiness N4): matters for
    whether `tests/e2e` is excluded from unit runs.
*   **ESLint rationale inaccurate** (style L472): `eslint .` applies repo-wide;
    the goal is that the root run does not lint `companion/`.
*   **"Honestly" is subjective** (style L602): use "visibly marked".
*   **"Lifecycle states" undefined** (style L517): enumerate them.
*   **Grant-check signature missing** (style L510): give it, or reference the
    policy type.
*   **`SuggestionsViewMode` ambiguity** (style L530): say whether it is a
    parameter or an enum value.
*   **"Browser-offset" unexplained** (style L538): the panel does not render the
    document, so name the actual consumer.
*   **Bullet labels inconsistent** (style L646, L648): normalize to the script
    names.
*   **Reuse not acknowledged** (codebase 9): `tests/helpers/runtime.ts` already
    spawns a process on an OS-assigned port and waits for an IPC ready message,
    which items 11 and 64 need; and `bin/gdocs-mcp/src/convert/` is adjacent to
    `google/convert.ts` (different concern, but the plan should say why it is not
    reused).

## Reviewer confidence notes

*   **egm-implementation-readiness:** Reviewed the plan section only; did not read
    the four review reports, so some findings may be partially satisfied
    elsewhere.
*   **egm-codebase-details:** Verified all five Modify targets and every Create
    path against the repo. Did not verify Google API field names against the live
    API.
*   **egm-style:** Did not audit slice-level feasibility or sections outside
    457–660.

## Bottom line

The plan is a good architectural inventory but not implementation-ready. The
Zero-Decision Rule is violated across the core contracts, the HTTP API, the MCP
surface, and the benchmark; the workspace change silently breaks an existing
test; and the dependency list cannot build. It needs one more pass that turns each
file line into signatures, schemas, and the route and tool tables.
