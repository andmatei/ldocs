# Implementation Readiness Report (Re-audit) — Stage 9

*   **Target:** `ldocs/companion/docs/designs/companion.md` (Detailed Implementation Plan, lines 679–896)
*   **Reviewers:** egm-implementation-readiness, egm-codebase-details, egm-style
*   **Standard:** Implementation Readiness Standard
*   **Date:** 2026-11-22
*   **Note:** re-audit after the revision pass. **[multi]** marks findings raised by
    more than one reviewer.

## Closed since the first pass

Merge hedge; workspace test breakage (item 10 and root gate); dependency names;
fake-host injection for the E2E; benchmark harness removal; tsconfig split;
architecture test and ESLint rule; index ownership; bundle/store split;
panel-serving module; partial-failure criterion; opt-in live test file; root gate
and Prettier; port rule and anchor constants.

## 🔴 Blocker

### 1. Slice 1 cannot build or pass on its own — `Operation` is created in Slice 2 **[readiness, zoom-out, comprehension]**

*   **Where:** items 14, 16, 21, 44 (Slice 1) versus item 53 (Slice 2).
*   **Gap:** `DocumentHost.applyOperation(operation: Operation)`,
    `checkGrant(mode, operation)`, and the policy tests all consume the `Operation`
    union, declared a Slice 2 deliverable. Item 44 additionally asserts
    `create-tab` and `create-named-range`, both Slice 2 kinds. Slice 1's gate is
    unreachable, which violates the Phasing requirement.
*   **Change:** Move the `Operation` union (with `Mark` and `FormattingPolicy`)
    into Slice 1 as a type-only `src/core/operations.ts`; leave item 53 as "add
    per-operation validation rules". Move the `create-tab` and
    `create-named-range` assertions to Slice 2.

### 2. No path base: items 14–64 are bare and resolve into the parked editor tree **[readiness, codebase, style]**

*   **Where:** intro L681–683; items 14–64 (L730–876) versus items 1–13.
*   **Gap:** Items 1–13 prefix new files with `companion/`; from item 14 the prefix
    disappears, so `src/core/document-host.ts` reads as `ldocs/src/core/...` inside
    the parked editor, which fails the root test `uses only approved top-level
    source boundaries` and collides with the editor. The Repository-layout section
    contradicts the plan's own shorthand.
*   **Change:** Add one line to the plan intro: "All paths from item 14 onward are
    relative to `companion/`; items 1–13 mix the repo root and `companion/`
    explicitly." Or prefix every path with its full root.

### 3. `Mark` is undefined — `format` is unimplementable **[readiness, comprehension]**

*   **Where:** Interfaces L413 and L419; consumed by items 16, 21, 53.
*   **Gap:** `Mark` appears twice and is never defined; the `FormattingPolicy`
    variants are unexplained. The plan defers to "Interfaces", so the implementer
    must invent the text-style model.
*   **Change:** Add `type Mark` with the exact style fields `updateTextStyle`
    needs, and one line each for `match-previous`, `match-next`, and `namedStyle`.

### 4. `Reference` has no `status` field, but the algorithm and Slice 1 must mark `orphaned` **[readiness, comprehension, critic]**

*   **Where:** design L278–285 and Interfaces L399–407; item 25 and item 29.
*   **Gap:** The anchor algorithm's terminal state is `orphaned`, but `Reference`
    has no field to hold it, and the design promises to surface it. The implementer
    must invent where the state lives and how it reaches the panel and MCP reads.
*   **Change:** Add `status: "attached" | "remapped" | "orphaned"` to `Reference`
    (anchor-only; meaningless on edit targets), or define an anchor result type that
    wraps the range.

## 🟡 Major

### 5. One path, two files: `tests/architecture/boundaries.test.ts` is both Modify and Create **[readiness, codebase, style]**

Items 10 and 43. Identical strings for two different trees. **Change:** keep item
10 as the repository-root path and write item 43 as
`companion/tests/architecture/core-boundaries.test.ts`.

### 6. No Drive client and no owner for the Google comment calls **[readiness, zoom-out]**

Component 3 and the layout say the adapter is two clients, but the plan creates
only `auth.ts`, `docs-client.ts`, `convert.ts`, and `host.ts`, while
`DocumentHost` requires `createComment`, `reply`, `resolve`, and `listComments`,
and item 29 refreshes Google comments. **Change:** add
`companion/src/google/drive-client.ts` to Slice 1 and say `host.ts` composes Docs
and Drive, or state that `host.ts` owns the Drive calls and drop the "two clients"
wording.

### 7. `DocumentHost` return types are still undefined **[readiness, comprehension]**

`ReadResult`, `CommentRef`, `RemoteComment` are named only as return types;
`ApplyResult` exists only as prose; no method states an error contract. **Change:**
define `ReadResult` and `ApplyResult`, and drop `createComment`, `reply`,
`resolve`, and `listComments` from `DocumentHost` since publish is cut — which
removes the need for `CommentRef` and `RemoteComment`.

### 8. `checkGrant`'s input domain is undefined **[readiness, comprehension, critic]**

The matrix includes `create-comment`, `reply`, and `resolve`, but those are not
members of `Operation`, and matrix names differ from tool names. **Change:** add a
comment action to the union or define a separate `Action` type, and align the
names.

### 9. Slice 1's MCP server exposes Slice 2 tools whose backends do not exist yet **[readiness, codebase]**

Item 35 says "the resources and tools from Interfaces", but `list_tasks` needs the
task queue and `propose_edit`/`apply_edit` need the write queue, both Slice 2.
**Change:** enumerate the Slice 1 tool subset and add the write and task tools in
Slice 2.

### 10. Panel interface undefined **[readiness]**

Item 39 and items 40–42 give no API-client method list, no component props, and no
state model. **Change:** list the `api.ts` method names (one per delta route plus
the SSE subscription) and each component's props.

### 11. Companion-only persisted schemas undefined **[readiness, comprehension]**

`agents.json`, `audit.ndjson`, and `install.json` exist only in the companion, so
the blanket deferral does not cover them. **Change:** add a typed shape for
`agents.json`, one line for the `audit.ndjson` record (design L255–258 already
gives its fields), and the `install.json` shape `{ secret, port }`.

### 12. Agent session, token, and the MCP connection-metadata file undefined **[readiness]**

Item 27 and items 33, 36. "Session" is never defined versus registration or
connection; the token format, lifetime, and capability scoping are unstated; the
metadata file's name and shape are unstated. **Change:** define the three in one
line, give the token format and lifetime, and name the metadata file with its
fields.

### 13. SSE event payloads undefined for the new event types **[readiness]**

Item 32 and item 39. `task`, `agent`, and `mirror-refresh` are companion-only and
have no payload fields. **Change:** enumerate the event types with their payload
fields.

### 14. Pairing is never defined **[readiness, comprehension, critic]**

Items 8, 29, and 52 use "pair" as self-evident. **Change:** one line in item 29:
"pair = `POST /api/v1/documents/open { url }`, which fetches and writes
`manifest.json`."

### 15. `Operation` validation rules referenced but not given **[readiness]**

Item 53 says "the union and its validation rules", but the Interfaces section
gives no rules (`startIndex < endIndex`, non-empty text, non-empty marks).
**Change:** list the rules alongside the union, or inline them in item 53.

### 16. Delta-route request and response bodies and status codes undefined **[readiness]**

Items 30, 31, and 32. **Change:** add request and response schemas and status codes
for the delta routes.

### 17. `suggestionsViewMode` value unspecified **[readiness, style]**

Item 19. **Change:** state the literal value, `SUGGESTIONS_INLINE`.

### 18. The `auth.ts` reuse claim contradicts the code on disk **[readiness, codebase, zoom-out]**

Item 18 and Alternative F. `bin/gdocs-mcp/src/auth.ts` implements OAuth2
interactive and service-account JSON with scope `drive.file`; there is no ADC
adapter to adapt. **Change:** state the ADC adapter as new work and cite `auth.ts`
only as source material for the OAuth path.

### 19. Dependency versions are unset, and one conflicts across the repos **[codebase]**

Item 1 lists names only. `ldocs/package.json` pins `zod ^4.4.3`, while
`bin/gdocs-mcp/package.json` pins `zod ^3.25.0` and `@modelcontextprotocol/sdk
^1.29.0`, whose peer range is zod 3. The plan uses zod in both the MCP server and
the routes. **Change:** pin each dependency, align shared ones to
`ldocs/package.json`, and state the MCP SDK version and its zod peer requirement.

### 20. E2E daemon-start mechanism is misattributed and its file is missing **[codebase]**

Item 6 says the Playwright config runs against a daemon on an OS-assigned port,
but in the repo the daemon is started by `tests/e2e/fixtures.ts` through
`tests/helpers/runtime.ts` (build, spawn, `LDOCS_PORT=0`, wait for the ready
message). The companion's target list has no equivalent. **Change:** add
`companion/tests/e2e/fixtures.ts` and a helper, or specify a Playwright
`webServer` or global setup, and correct item 6.

### 21. Panel `index.html` location versus the Vite root is unspecified **[codebase]**

Item 37 puts the entry at `src/ui/index.html`, but the editor keeps `index.html`
at the Vite root, and `@fastify/vite` loads it from `root` by default. Item 4 never
states the root. **Change:** fix the Vite `root` and the `index.html` location,
matching the editor's pattern.

### 22. `convert.ts` and `reference-index.ts` still both claim to produce the index **[style]**

Items 20 and 24 contradict; only item 24's parenthetical resolves it. **Change:**
reword item 20 to describe conversion helpers and drop "into the reference index".

### 23. "Browser code" is not enumerable **[style, codebase]**

Item 7 and item 43 forbid importing "browser code", which has no defined members.
**Change:** enumerate the forbidden specifiers (`react`, `react-dom`, `src/ui/**`)
or state the exact path pattern.

### 24. The audit rotation bound is never configured **[style]**

Item 64 rotates "at the configured size bound", but item 26 defines no such key.
**Change:** add the field and default to item 26 and reference it by name.

## 🟢 Nit

*   `.prettierignore` item is a no-op (item 13): `dist/`, `coverage/`, and
    `test-results/` already match at any depth.
*   Root gate is redundant: `pnpm verify` already runs lint, typecheck, and test.
    Reduce to `pnpm verify`.
*   Slice 3's gate is partly delivered in Slice 1 (staleness indicator in
    `App.tsx`).
*   Slice 2's gate needs credentials; state that item 58 is the default-suite
    proxy.
*   Intro deferral conflicts with item 35 on the source of the tool list.
*   `reopen` (item 31) has no route in the design or the delta-routes table.
*   Dependency versions unpinned; say "match the root `package.json` where shared".
*   "(engineer action)" (item 30) is undefined; resolve with zoom-out M2.
*   Default port value absent (item 26).
*   Item 20 ignores `bin/gdocs-mcp/src/convert/` (a different concern); add one
    line saying it is not reused.
*   Ambiguous reference path: L682–683 cites the prior architecture relatively;
    use the absolute path as elsewhere.
*   Mode hyphenation inconsistent ("Suggestion-mode" versus "Suggestion mode").
*   `suggestionsViewMode` versus `SuggestionsViewMode` spelling.
*   "orphan recovery" (item 25 test list) implies a behaviour the design does not
    have; rename to "orphan marking".
*   `LDOCS_COMPANION_FAKE_HOST` is an env var, not a flag; state its value.
*   Several entries name a topic rather than an action; give exported names or cite
    the Interfaces section.
*   Assorted wording nits: "shape" → "type"; "user-only permissions" → name the
    mode (`0600`); "leave the editor's gate green" → "so the editor's gate still
    passes"; duplicate "requires credentials" note.

## Bottom line

The three-slice restructuring is present, but the slices are not independently
buildable (Blocker 1), the file list has no stated base and one duplicate path
(Blockers 2, Major 5), and the plan's "typed as in Interfaces" deferral lands on an
Interfaces section still missing `Mark`, the host result types, and the anchor
`status` (Blockers 3 and 4, Major 7). Those five are what an implementer hits in
the first hour.
