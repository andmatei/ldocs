# Intermediate Zoom Out Report (Re-audit) — Stage 8

*   **Target:** `ldocs/companion/docs/designs/companion.md` (896 lines, revised)
*   **Reviewer:** egm-zoom-out
*   **Standard:** Zoom Out Standard
*   **Context:** re-audit reports for stages 5, 6, and 7
*   **Date:** 2026-11-21

## Verdict

The revised design still solves the root problem in the simplest *architecturally
correct* way: mirror → local model, three modes → permission boundary, audit log →
attribution. The revision pass (adopt prior art, cut publish / local proposals /
benchmark harness, demote the token goal) holds, and the three correctness bugs
the re-audit found are necessary, small fixes — not over-building.

The judgment the re-audit gets wrong is the other half of its list: the
missing-schema findings are roughly one third genuine one-liners and two thirds
field-level detail that would push a high-altitude design into the weeds and
duplicate the prior architecture. Two re-audit fixes would actively over-build if
applied literally.

**No Blocker.**

## 🟡 Major

### M1. Panel tasking is a fourth subsystem that maps to none of the three root gaps

*   **Scope:** Request flows "Task" (L308–313); tool `list_tasks` (L485); plan
    items 54–59 (`core/tasks.ts`, `daemon/routes/tasks.ts`, `TaskQueue.tsx`,
    `tasks.test.ts`); `next_task` and acknowledgement.
*   **Rationale:** The Problem (L36–44) names exactly three gaps: no local model,
    no permission boundary, no attribution. Tasking closes none of them. The design
    already assumes the engineer is in a terminal with their own agent; the
    companion's job is document access plus the mode gate. The Stage 8
    intermediate zoom-out asked whether the companion should own tasking in v1 at
    all; the revision kept it and added states, a blocking `next_task`, and
    acknowledgement — about five or six files and a UI component for a workflow
    convenience. It is the single largest remaining YAGNI surface.
*   **Recommendation:** Either cut tasking (CUJ 1 becomes "the engineer asks the
    agent in the terminal; the agent reads the mirror; it creates private
    comments") or keep it and state plainly that it is the one non-root subsystem
    and why it is v1.

### M2. "Distinct engineer action" over-builds a boundary a same-user agent can bypass

*   **Scope:** L468, L474, L605, L628. Re-audit zoom-out M5 and critic 17.
*   **Rationale:** The per-install secret is agent-readable, so an engineer action
    the agent can also perform is not a boundary. The re-audit's first option — a
    second credential never written to `install.json`, entered in the panel, with a
    test — is credential theatre on a single-user machine and adds machinery the
    agent can still defeat. The zoom-out-correct fix is to delete the phrase and
    state the escalation is accepted, not defended.
*   **Recommendation:** Take the re-audit's second option, not its first. Remove
    "distinct engineer action" everywhere and say the mode route is protected by
    the same agent-readable secret.

### M3. The missing-schema findings are split; writing them all out would over-build

*   **Scope:** Comprehension B1, B2, B5, M2, M3, M7; critic 9–15; readiness 1, 4,
    5, 14–17. The re-audit asks for typed schemas for every persisted file, every
    HTTP route body and status, every MCP tool result and error, and every SSE
    payload.
*   **Rationale:** The design's own decision is to adopt
    `goals/local-google-docs-agent/architecture.md` and specify only the delta
    (L205–223). That prior document carries the shape of the shared contracts: the
    bundle file list with per-file purpose and schema version (§5), the
    `ReviewAnchor` model with `status` (§7), the manual refresh model (§8), the
    route list (§9), the MCP resource and tool names (§10), and the
    `CredentialProvider` and ADC boundary (§12). Enumerating zod schemas and HTTP
    bodies for all of it here is the field-level detail the standard calls a weed,
    and it re-derives what the prior protocol package owns.
    *   **Genuinely new, define in one line each:** `Mark` (used in the union,
        L413 and L419 — `updateTextStyle` is unimplementable without it);
        `ReadResult` and `ApplyResult` fields (the write path depends on them);
        the `status` field on `Reference` (see N1); and the two companion-only
        files `agents.json` and `audit.ndjson` (the audit record shape is already
        given in prose at L255–258).
    *   **Carried, do not re-specify here:** full typed schemas per file, all HTTP
        request and response bodies, all MCP tool output and error schemas, and
        SSE payloads. State that request and response schemas follow the prior
        architecture's protocol-package convention, and give bodies only for the
        five delta routes.
*   **Recommendation:** Apply the new-versus-carried split. Do not turn the design
    into a schema catalogue.

### M4. Problem 1 is not closed by a slice-based mirror

*   **Scope:** L36–39; Read flow L315–318; Risks "Large document" L635.
*   **Rationale:** The stated gap is that the agent "cannot hold the whole document
    in view." A slice-addressed mirror gives structure and complete *reachability*,
    but a large document still does not fit in context. The headline claim
    overstates what the design delivers. The fix is a reword, not new
    architecture.
*   **Recommendation:** Reword Problem 1 to "structure and complete reachability
    without per-piece requests," or state how whole-document context is achieved.

## 🟢 Nit

*   **N1. Anchor contradiction — the fix is one field, and `snapshotHash` should
    stay dropped.** L209–213 versus L399–407. Add
    `status: "attached" | "remapped" | "orphaned"` to `Reference` and state that
    `Reference` replaces `ReviewAnchor`. Drop `snapshotHash`: the design already
    re-anchors by quoted text plus context, so the hash adds state with no
    consumer. Note that `status` is anchor-only and meaningless on edit-target
    references.
*   **N2. `CommentRef` and `createComment` are dead in v1 — cut, do not define.**
    L449, L452. Publishing is cut, so nothing calls the Google `createComment`.
    Removing it deletes the `CommentRef` type the comprehension report asks you to
    specify. A cut, not a spec.
*   **N3. `DocumentHost` "leaks Google" — the re-audit's fix would over-build.**
    Critic 14 and comprehension M10 propose moving `writeMode` and the response
    fields behind the adapter. That adds a provider-neutral mapping layer the prior
    art explicitly rejects ("There is no provider-neutral normalized document
    layer … it would add mapping work and could reduce fidelity"). The smaller fix
    is wording: state the invariant covers imports only and the model is
    intentionally Google-shaped, which L243–245 already half-says.
*   **N4. Correct the false deferral claim.** L223 and L392–394 say anything not
    described is defined by the prior document. It is not: the prior bundle uses
    `review/local-threads.json` and `diagnostics/` and defines neither
    `agents.json` nor `audit.ndjson`, and the new types exist in neither document.
    Name only the files genuinely shared. This is the substantive core of
    comprehension B5, and it is one line.
*   **N5. Pairing is one line.** L11–13, L79, L151. Equate "pair" with the prior
    `POST /api/v1/documents/open` rather than writing a new flow.
*   **N6. If tasking is kept, name the task states and the ack tool in one line.**
    Critic 8 and comprehension M5. `next_task` and acknowledgement are in prose but
    absent from the tools table.
*   **N7. `sessions.ts` is under-justified.** Item 27. "Agent session issuance"
    plus a per-agent capability token is a second auth mechanism alongside the
    per-install secret. Define session versus registration versus token, or drop
    `sessions.ts` if `agentId` plus the per-install secret suffices.
*   **N8. `FormattingPolicy` and the `format` operation may exceed v1.** L409–421.
    Four formatting policies plus a standalone `format` to `updateTextStyle`
    operation is more than "propose a paragraph replacement" (CUJ 2) needs. Define
    `Mark` in one line and justify the four policies or trim to what CUJ 2
    requires.
*   **N9. The `auth.ts` reuse claim is factually wrong.** Item 18 and Alternative
    F. `bin/gdocs-mcp/src/auth.ts` implements OAuth2-interactive and
    service-account JSON with scope `drive.file`; there is no ADC adapter to adapt
    (verified on disk). Reword to "structural reference only".
*   **N10. Write-flow altitude drop.** L331–337 put `commentUpdateState` and
    `suggestionResponses` enum handling in the high-level Request flows section.
    Keep the rule there and leave enum-level handling to the adapter. The
    correctness fix itself is necessary and minimal: require `ALL_SAVED` only when
    the batch includes comment or suggestion requests, accept
    `NO_UPDATES_REQUESTED` for pure edits, and for `SUGGEST` assert a non-empty
    `createdSuggestionIds`. Do not expand it into an enum catalogue.

## Reviewer confidence notes

*   Did not exercise the live Docs or Drive APIs, so the two external-API facts the
    re-audit relies on (a pure-edit batch returns `NO_UPDATES_REQUESTED`, and the
    `InsertCommentRequest` capability) are taken on the critic's word. If those are
    wrong, critic Blocker 1 and Major 4 soften.
*   Skipped line-auditing the plan's path and slice defects (re-audit M1–M4); those
    are implementation-readiness hygiene, already reported.
*   **Risk:** if the missing-schema findings are applied wholesale, the design will
    grow into the weeds and re-derive the prior protocol package. Only the
    one-third that is genuinely new should be written out.
