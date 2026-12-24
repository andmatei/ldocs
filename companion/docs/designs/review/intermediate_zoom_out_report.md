# Intermediate Zoom Out Report — Stage 8

*   **Target:** `ldocs/companion/docs/designs/companion.md`
*   **Reviewer:** egm-zoom-out
*   **Standard:** Zoom Out Standard
*   **Context:** `zoom_out_report.md`, `comprehension_report.md`, `critic_report.md`
*   **Date:** 2026-11-21

**Framing.** The design solves the root problem cleanly: mirror → local model,
three modes → permission boundary, audit log → attribution. That mapping is
minimal and correct. The risk is not the root. It is that (a) a prior in-repo
design already resolves most of the "missing" details the earlier reports ask to
add, and (b) several of those fixes would enlarge v1 past the minimal solution.
This review is therefore mostly about *adopt versus re-derive* and *cut versus
specify*.

## 🔴 Blocker

### B1. The design re-derives a stack that `goals/local-google-docs-agent/architecture.md` already specifies

*   **Scope:** §Document mirror (226–248), MCP transport (files 40–42), routes
    (files 34–38), anchors (file 29), auth (file 21), Additional Resources (437).
*   **Rationale:** `architecture.md` already fixes the bundle layout, the anchor
    model (`snapshotHash`, `tabId`, structural path, UTF-16 range,
    `attached|remapped|orphaned`), the manual content and comment refresh model
    with "no background poller", the exact local HTTP and SSE route list, the MCP
    resource URIs and tool names, and the `CredentialProvider` and gcloud-ADC
    boundary. The companion cites this goal but re-derives all of it as new. Most
    of the comprehension report's "genuinely missing" list is not missing; it
    exists one directory over.
*   **Fix:** Adopt the prior design and specify only the delta: permission modes,
    the write path, native suggestions, and audit attribution. Do not expand this
    document with field-level schemas that already exist.
*   **This also corrects the Stage 5 report's B1.** `architecture.md` §13
    explicitly rejects gdocs-mcp's model: its file, Markdown, and whole-document
    replacement conflicts with tab fidelity and safe shared-document handling.
    So "reuse `bin/gdocs-mcp`" is only half right: `auth.ts` and the
    `googleapis` and MCP-SDK wiring are reusable; `drive.ts`'s whole-document
    `files.update` is the model the prior art rejects, because it detaches
    anchors — the very thing this design's comment preservation needs.

### B2. The token benchmark harness is premature optimization and its Goal is unverifiable

*   **Scope:** Goals (90–95), Token benchmark (294–300), files 52–54, Verification
    (650–651).
*   **Rationale:** The design concedes the cost source is "not yet known" and the
    reduction "must be demonstrated," then commits to a maintained two-stack
    runner plus a four-way attribution engine, and leaves attribution open. This
    is the clearest YAGNI cut in the document.
*   **Fix:** Cut the harness to a one-off manual comparison and demote "fewer
    tokens" from a Goal to a hypothesis. Do not let the comprehension and critic
    findings turn a speculative measurement into specified infrastructure.

### B3. Google publish in v1 is scope creep against an unproven API

*   **Scope:** CUJ 4 (154–160), Publish flow (284–287), files 23/37/51.
*   **Rationale:** Prior facts gate publishing behind a live proof of anchored
    behavior, and the critic shows Drive-created comments on Docs may be
    unanchored regardless, making the anchored path potentially dead code.
*   **Fix:** Cut publish from v1. Keep private threads local, which already
    satisfies the privacy goal and the Reviewer default.

## 🟡 Major

### M1. Mandatory write queue plus post-write re-read is over-built

*   **Scope:** Goals (82–84), component 7, Write flow steps 3–6, file 32.
*   **Rationale:** `writeControl.requiredRevisionId` already gives atomic
    optimistic concurrency. The comprehension report asks to specify detailed
    verification semantics on top of a step that should not be mandatory.
*   **Fix:** Keep a trivial per-document mutex if concurrent agents are real, make
    the re-read a diagnostic for structural author-mode edits only, and do not
    specify pass-or-fail criteria for a step you should mostly delete.

### M2. Local proposals duplicate Google native suggestions

*   **Scope:** component 4, file 18 (`core/proposals.ts`), file 50, CUJ 2.
*   **Rationale:** In suggestion mode the proposal already exists as a native
    Google suggestion, which contradicts the design's own "no second document
    model to keep in sync" claim (240–242). The comprehension report would
    enumerate proposal lifecycle states, deepening the duplication.
*   **Fix:** Cut the local proposal model; Google's suggestion is the source of
    truth. Keep a local thread lifecycle only for private reviewer comments, which
    genuinely do not exist in Google until published. File 18 conflates the two;
    split and delete the proposal half.

### M3. Task orchestration may not belong in v1 at all

*   **Scope:** §Request flows "Task" (263–265), files 17/36, `daemon/sessions.ts`.
*   **Rationale:** The comprehension and critic reports correctly note stdio MCP
    cannot push work, and both propose adding a delivery mechanism. No report asks
    whether the companion should own tasking in v1. The engineer is already in a
    terminal talking to their own agent; the companion's job is document access
    plus the permission gate. Addressed-comment tasking also requires polling, a
    stated non-goal.
*   **Fix:** Cut addressed-comment tasking, removing the contradiction. If panel
    tasking stays, make it a plain pollable queue. This removes routing,
    idempotency keying, and comment-detection machinery rather than adding it.

### M4. Mirror freshness is genuinely missing, but the fix is small

*   **Scope:** Open Questions (116–117), Performance (423); critic finding 7.
*   **Rationale:** Reads served from the mirror with no polling and no staleness
    signal is the exact failure the design claims to fix.
*   **Fix:** Adopt the prior resolution: a refresh timestamp in `manifest.json` and
    a staleness indicator in the panel and on MCP reads. Do not build a poller.

### M5. Security fixes for mode escalation risk building a boundary the agent can bypass

*   **Scope:** critic findings 1 and 11; component 2, Credential boundary, file 30.
*   **Rationale:** The per-install secret is readable by any process running as
    the same OS user, and ADC in `$HOME` is agent-readable, so "no credential ever
    reaches an agent process" (line 89) is unenforceable as stated. A separate
    engineer credential only adds defense-in-depth if the agent cannot read it —
    which, on a single-user machine with same-user agents, it can.
*   **Fix:** State these as documented trust boundaries, reword the Goal to "the
    daemon never transmits the token to agents," scope agent tokens to agent
    capabilities, and record the residual risk. Do not build credential separation
    a same-user agent defeats.

### M6. Two products in one repo, with the shared runtime copied instead of consumed

*   **Scope:** component 1, Repository layout (309–329), files 1–12.
*   **Rationale:** The companion sits inside `ldocs/` and re-copies the Fastify,
    Vite, React, eslint, tsconfig, Playwright, and Vitest setup while refusing to
    import it, contradicting the prior fact that it "lives in a new standalone
    repository".
*   **Fix:** Pick one: a standalone repository per the prior fact, or a real
    workspace package consuming the shared configs. Copying seven config files is
    waste; since the design already chose same-repo coupling, a shared config
    package is the smaller change.

### M7. Risks and Mitigations is genuinely missing

*   **Scope:** Non-Functional Requirements (406–431); critic finding 5.
*   **Rationale:** The standard requires failure modes and mitigations, and prior
    HIGH risks (comment-anchor fidelity, sidecar durability, stale anchors, local
    data sensitivity) were dropped.
*   **Fix:** Keep it a short register (rate limits, partial batch failures, token
    expiry mid-session, mirror corruption, anchor ambiguity, privilege escalation,
    stale mirror) — a table, not a subsystem.

## 🟢 Nit

*   **N1. Open Questions contradict resolved decisions** (zoom-out 8, critic 15):
    Transport, default mode, and write-conflict handling are decided in the body;
    token attribution is both a Goal and an open question. Add a Decisions note
    and keep only mirror-refresh policy, distribution, and benchmark definition
    open.
*   **N2. Load-bearing jargon undefined** (critic 6/17, comprehension 15/16/18):
    "parked editor," "M0 setup," "DRI," "grant." One line each.
*   **N3. Stale or duplicate artifacts** (zoom-out 11, comprehension 10):
    `companion/design_draft.md` duplicates this design; the README lists
    `src/domain/` and `src/adapters/` that do not exist. Keep one design copy;
    correct the tree references.
*   **N4. Host versus provider contradiction** (zoom-out 12, critic 13):
    reconcile, and state plainly that the reference model is Google-shaped for
    now.
*   **N5. `DocumentHost` second-host rationale** (zoom-out 7, critic 13): keep the
    interface strictly as a test seam; delete the speculative local-host
    justification.
*   **N6. Acronyms not expanded** (comprehension 25, critic 17): SSE, MCP, NDJSON,
    ADC, CUJ, CRDT, DRI.

## Bottom line

*   **Root problem:** solved, minimally.
*   **Necessary additions the reports are right about:** adopt the prior
    architecture (B1), add a Risks register (M7), surface mirror staleness (M4),
    resolve the open-versus-decided contradiction (N1).
*   **Over-building the reports would induce if taken literally:** the benchmark
    harness (B2); re-specifying routes, MCP, bundle, and anchor schemas instead of
    adopting them (B1); growing post-write verification (M1) and the local
    proposal lifecycle (M2); adding task-delivery and watch machinery (M3).
*   **Biggest cuts:** benchmark harness, Google publish, local proposal model,
    addressed-comment tasking.

## Reviewer's note on confidence

The reviewer did not inventory every file under `bin/gdocs-mcp/src/tools` or
`apix-skills/`; the reuse split is indicative. If `goals/local-google-docs-agent`
is considered superseded rather than prior art, B1 softens to "state the
supersession and reuse its resolutions", but the duplication concern still
stands.
