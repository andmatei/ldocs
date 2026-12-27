# Zoom Out Report — Stage 5 (Initial Zoom Out Review)

*   **Target:** `ldocs/companion/docs/designs/companion.md`
*   **Reviewer:** egm-zoom-out
*   **Standard:** Zoom Out Standard
*   **Date:** 2026-11-20

Findings are grouped by severity. Each gives the location, what is wrong, and
the concrete change proposed.

## 🔴 Blocker

### 1. Reinvents the in-repo `gdocs-mcp` Google/MCP stack instead of reusing it

*   **Scope:** "The current workaround" (44–48), "Google adapter" component
    (202–205), "MCP transport" (578–586), plan files 21–24 and 40–42.
*   **What's wrong:** The doc treats `bin/gdocs-mcp` only as the benchmark
    baseline, but that directory already contains a working Google stack:
    `auth.ts`, `drive.ts` (Drive v3 + `quotedFileContent`), `convert/` (html↔md),
    `tools/` (link/pull/push/status/unlink), `sidecar.ts`, `config.ts`, with
    `googleapis` and `@modelcontextprotocol/sdk` already installed and vitest
    sidecar tests. A prior goal, `goals/local-agent-doc-workbench` step 6, plans
    to seed a `packages/google-docs/` from `bin/gdocs-mcp/src/auth.ts`,
    `drive.ts`, converters, tools, and sidecar tests. This design proposes fresh
    `google/auth.ts`, `google/docs-client.ts`, `google/drive-client.ts`,
    `google/convert.ts`, `mcp/client.ts`, `mcp/server.ts` and never mentions
    seeding from it. Standard §4 (Codebase Reuse).
*   **Concrete change:** Add a "Reuse" subsection naming which modules are adapted
    from `bin/gdocs-mcp` (auth/ADC, Drive comment list/reply/resolve, MCP SDK
    wiring, sidecar store pattern) and which are genuinely new (suggestion-mode
    writes, reference/anchor model, permission modes, write queue).

### 2. Duplicates the in-repo ldocs runtime and configs; two products, zero sharing

*   **Scope:** "Companion daemon" component (192–197), "Repository layout"
    (309–329), plan files 1–12.
*   **What's wrong:** `ldocs` already is a Fastify+Vite+React M0 runtime:
    `src/server/app.ts`, `src/server/frontend.ts`, `src/client/main.tsx`, plus
    `vite.config.ts`, `eslint.config.js`, `tsconfig.base.json`,
    `tsconfig.server.json`, `tsconfig.tools.json`, `playwright.config.ts`,
    `vitest.config.ts`, `vitest.runtime.config.ts`. The plan copies all of it
    (files 6–12) and explicitly refuses to import it. Meanwhile an earlier goal
    fact (`local-google-docs-agent` facts.md:23) said the app "lives in a new
    standalone repository." The design takes the worst of both: same repo, no
    sharing.
*   **Concrete change:** Pick one. Either (a) make the companion standalone per
    the prior fact, or (b) make it a real workspace package that consumes the
    existing runtime and configs. Do not place it inside `ldocs/` while
    re-copying `ldocs`' build config.

## 🟡 Major

### 3. The token benchmark is premature optimization and drives speculative infrastructure

*   **Scope:** Goals (90–95), "Token benchmark" (294–300), plan files 52–54,
    Verification "Benchmark" (650–651).
*   **What's wrong:** The design concedes the cost source is "not yet known" and
    the reduction "must be demonstrated," yet it commits to a maintained
    two-stack runner plus a four-way token-attribution engine, and leaves "Token
    attribution" as an unresolved Open Question. That is a large speculative
    investment against a Goal that is itself unproven.
*   **Concrete change:** Remove "spends fewer tokens per task" as a v1 Goal. If
    measurement is wanted, do a one-off manual comparison, not a harness with an
    attribution engine. Re-add only after the mirror and modes work.

### 4. Write path is over-built: serialized queue plus mandatory post-write re-read

*   **Scope:** Goals (82–84), component 7 (219–221), Write flow steps 3–6
    (271–283), plan file 32.
*   **What's wrong:** `writeControl.requiredRevisionId` already gives atomic
    optimistic concurrency at Google. A bespoke per-document serialized queue and
    a re-read verification round trip on every write add latency and code for a
    single-user local tool, and duplicate the guarantee Google already provides.
*   **Concrete change:** Rely on `requiredRevisionId` for conflict safety. Make
    the post-write re-read a diagnostic for structural author-mode edits only,
    not a mandatory step on every write.

### 5. Publishing private threads to Google in v1 is scope creep against an unproven API

*   **Scope:** CUJ 4 (154–160), Publish flow (284–287), plan files 23/37/51.
*   **What's wrong:** The prior facts gate Google comment publishing behind "a
    live API proof of anchored-comment behavior" (`local-google-docs-agent`
    facts.md:17), and the workbench plan lists Google comment anchors as HIGH
    risk and a milestone-B item. This design pulls full publish plus the
    anchored/unanchored fallback into slice 3.
*   **Concrete change:** Defer publish to a later slice gated on the live anchor
    spike. v1 keeps private threads local, which already satisfies the privacy
    goal and the Reviewer default.

### 6. Local `proposals.ts` duplicates Google's native suggestions

*   **Scope:** component 4 (206), plan file 18 (`core/proposals.ts`), file 50
    (`ProposalQueue.tsx`), CUJ 2 (137–143).
*   **What's wrong:** In suggestion mode the proposal already exists as a native
    Google suggestion. The doc prides itself on "no second document model to keep
    in sync" (240–242), yet introduces a local proposal lifecycle mirroring
    Google's.
*   **Concrete change:** For suggestion mode, make the Google suggestion the
    source of truth and have the panel read it through the Docs client. Keep a
    local proposal only if the pre-write constrained operation genuinely needs
    one, and state why.

### 7. `DocumentHost` is justified partly by a speculative second host

*   **Scope:** component 4 (208–211), plan file 20, Future Improvements (453–454),
    Non-Goals (106).
*   **What's wrong:** The interface's present-day reason (keeps Google out of the
    core; tests run against a fake host) is sound. The "door open for a local
    document host" framing is a speculative justification for a declared
    non-goal.
*   **Concrete change:** Keep the interface strictly as a test seam. Delete the
    second-host rationale and the "local document host" future item.

### 8. Open Questions contradicts decisions the body already made

*   **Scope:** Open Questions (111–123) vs Permission modes ("The default is
    Reviewer", 259), Transport (302–307), Write flow (`requiredRevisionId`,
    277–278).
*   **What's wrong:** Transport, Default mode, and Write conflict handling are
    listed as open but are resolved in the body; Token attribution is both a Goal
    and an open question. A reader cannot tell what is actually undecided.
*   **Concrete change:** Move resolved items into a "Decisions" note; keep only
    genuinely open ones (mirror refresh policy, distribution, benchmark
    definition).

## 🟢 Nit

### 9. Missing prior-art reference

Additional Resources (433–445) omits `goals/local-agent-doc-workbench`, the most
directly relevant prior design (durable review threads, anchor reconciliation,
private/public, Google provider, atomic store, conflict-safe sync). Add it, and
add `bin/gdocs-mcp/src` as source material, not only a baseline.

### 10. Stale source-tree reference

Plan file 3 (`tsconfig.json`, line 474) says the include is scoped to
`src/client` and `src/domain`; the real `src/` is `api/ app/ client/ server/`
(no `domain/`). Verify against the actual tree.

### 11. Duplicate design doc

`companion/design_draft.md` is byte-identical to
`companion/docs/designs/companion.md`. Two copies will drift; keep one.

### 12. Host-versus-provider contradiction

Overview says "Google Docs is only the first document host" (23–24) while
Non-Goals say "Document providers other than Google Docs" (106). Reconcile the
wording.

### 13. Unreconciled transport decision

The design commits to a stdio MCP shim, a localhost page, and SSE (302–307), but
`goals/ldocs-extension/interview.json` recommended an authenticated loopback
connector with WebSocket events. The doc never says why the earlier
recommendation changed.

## Reviewer's note on confidence

The reviewer did not read every file under `bin/gdocs-mcp/src/tools` or
`apix-skills/skills/google-docs/edit_doc.py` in full, so the exact reuse split in
finding 1 is indicative, not a line-level inventory. If the team consciously
accepts the "two uncoupled products in one repo" decision, findings 2 and 7
become nits rather than blockers, but the reuse gap in finding 1 stands
regardless.
