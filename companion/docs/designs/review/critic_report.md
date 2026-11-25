# Critic Report — Stage 7 (Critic Review)

*   **Target:** `ldocs/companion/docs/designs/companion.md` (feature specification, lines 1–456)
*   **Reviewers:** egm-design, egm-structural, egm-style
*   **Standard:** Feature Spec Standard
*   **Date:** 2026-11-21

Consolidated and de-duplicated. Each finding names the reviewer(s) that raised it.
Findings raised independently by more than one reviewer are marked **[multi]**.

## 🔴 Blocker

### 1. An agent can escalate its own mode **[design]**

*   **Where:** Components (192–197), Credential boundary (289–292), Security
    (410–419), `daemon/sessions.ts` (559).
*   **Flaw:** The per-install secret protects mutating routes, and agents run as
    the same OS user, so an agent can read `install.json` and call the set-mode
    route itself. "A mode is set by the engineer in the panel" (258) has no
    enforcement behind it.
*   **Change:** Separate engineer authority from agent authority. Require an
    engineer-held credential on grant and mode routes, give each agent a
    daemon-issued token that cannot authorize grant changes, and add a test that
    an agent token cannot raise its own mode.

### 2. Task delivery to a connected agent is architecturally impossible as described **[design, comprehension]**

*   **Where:** Request flows "Task" (263–265), Component 5 (212–214),
    `daemon/sessions.ts` (559), `core/tasks.ts` (514).
*   **Flaw:** The transport is a stdio MCP shim launched by the agent. An MCP
    server answers calls the agent makes; it cannot push work into a running
    agent. Nothing describes how an idle agent learns a task exists. CUJ 1 and
    CUJ 2 depend on it.
*   **Change:** Define the delivery mechanism (agent polls `list_tasks`, or a
    blocking `next_task`), including surfacing and acknowledgement.

### 3. Addressed-comment tasking contradicts the no-polling non-goal **[design, comprehension]**

*   **Where:** Non-Goals (105), Request flows "Task" (263), CUJ 1 (131).
*   **Flaw:** Tasks can come from a Google comment addressed to a handle, but
    automatic polling is a non-goal, so the daemon cannot discover a new comment.
    The address syntax is undefined.
*   **Change:** State the detection mechanism that replaces polling
    (panel-triggered refresh, or a Drive `changes` watch) and define the address
    syntax, or remove the addressed-comment entry point from v1.

### 4. Drive-API comments on Docs cannot be anchored **[design]**

*   **Where:** CUJ 4 (154–160), Publish flow (284–287), `google/drive-client.ts`
    (534–535).
*   **Flaw:** Google's documentation states that Workspace editor apps do not
    render comments created with the Drive API anchored to content; they treat
    them as unanchored, and a `quotedFileContent` without an anchor can render as
    "Original content deleted." The two branches the spec presents are not
    distinct outcomes. The prior facts gate this behind a live proof; the design
    promotes it to v1.
*   **Change:** Drop the anchored claim. Make "document-level comment quoting the
    selection, marked unanchored" the only honest v1 behavior, and gate any
    anchored path behind a live spike.

### 5. Missing Risks and Mitigations section **[design, structural]**

*   **Where:** Non-Functional Requirements (406–431).
*   **Flaw:** The standard requires failure modes, security implications,
    scalability limits, and mitigations. The document has Security, Performance,
    and Rollout subsections but no risk register. Known HIGH risks from prior work
    (comment-anchor fidelity, sidecar durability, stale anchors, local data
    sensitivity) are dropped rather than carried forward.
*   **Change:** Add a `## Risks & Mitigations` section, one row per failure mode
    (Google rate limits, partial batch failures, token expiry mid-session, mirror
    corruption, anchor ambiguity, agent privilege escalation) with a stated
    mitigation.

### 6. "parked own-format editor" is load-bearing but never defined **[style, comprehension]**

*   **Where:** Overview (22–24), and recurring at 196, 311, 316, 429, 439.
*   **Flaw:** The term carries the repo layout and rollout sections but is never
    defined; a fresh reader cannot tell whether the editor is frozen, abandoned,
    or deferred.
*   **Change:** Define it on first use and name its location, for example "a
    shelved, non-shipping own-format editor that lives at the repository root
    (`src/`)", and use that phrase consistently.

## 🟡 Major

### 7. Mirror freshness is unspecified, yet reads are served from the mirror **[design]**

*   **Where:** Open Questions (116–117), Document mirror (244–248), Performance
    (423), CUJ 1 (133).
*   **Flaw:** Reads never wait on Google, and polling is a non-goal, so the mirror
    can be arbitrarily stale, and the agent reasons over stale content with no
    signal — the exact failure the design claims to fix.
*   **Change:** Specify when the mirror is refreshed, how staleness is surfaced to
    the agent and the panel, and whether a read may be served past a bound.

### 8. The write path verifies against a revision it never establishes **[design]**

*   **Where:** Write flow (271–283), Open Questions (119–120), CUJ 3 (145–152).
*   **Flaw:** Step 4 sets `requiredRevisionId` "to the revision it verified," but
    the source of that revision is unstated. If it is the mirror's, the check is
    meaningless when the mirror is stale; if it is a live fetch, the reference was
    anchored against a different revision and must be re-anchored first.
*   **Change:** State that the daemon fetches the current revision at write time,
    re-anchors against it, and sets `requiredRevisionId` to it — or scope v1
    author mode to single-writer docs.

### 9. The token-reduction Goal is unverifiable by the spec's own admission **[design, zoom-out]**

*   **Where:** Goals (90–95), Token benchmark (294–300).
*   **Flaw:** A Goal asserts fewer tokens, but the benchmark is "a report, not a
    pass-or-fail assertion," the cost source is unknown, and the task set and
    attribution are Open Questions. The comparison is also against a stack doing a
    different job.
*   **Change:** Either make the benchmark a gate with a fixed task set and defined
    attribution, or demote "fewer tokens" from a Goal to a hypothesis.

### 10. Partial `batchUpdate` failures are not handled in the Write flow **[design]**

*   **Where:** Write flow (271–283), `google/docs-client.ts` (531–533).
*   **Flaw:** Google reports via `commentUpdateState` and `suggestionResponses`
    that content can commit while the comment or suggestion fails to save. The
    flow assumes success and verifies only content and formatting.
*   **Change:** Make those fields part of the success criteria, and define the
    outcome when content commits but the comment or suggestion does not.

### 11. "No Google credential ever reaches an agent process" is unenforceable as stated **[design]**

*   **Where:** Goals (89), Credential boundary (289–292), `google/auth.ts`
    (527–528).
*   **Flaw:** ADC lives in the user's home directory, readable by any process
    running as that user, including agents. The assertion is a policy, not a
    boundary.
*   **Change:** Either state that the boundary is "the daemon never transmits the
    token to agents" and record the residual risk, or use a store the agent cannot
    read.

### 12. Alternatives miss the two most relevant options and reverse a recorded decision **[design, zoom-out]**

*   **Where:** Alternatives Considered (331–404); prior artifacts.
*   **Flaw:** Two viable designs are absent: (a) reuse or seed from the in-repo
    `bin/gdocs-mcp` stack, which already has auth, Drive v3, comment operations,
    MCP wiring, and tests; (b) extend Plannotator, which Alternative F dismisses
    as having no Google provider even though the workbench plan specifies one.
    Alternative E also reverses the recorded interview decision ("native messaging
    now") without saying so.
*   **Change:** Add "reuse `bin/gdocs-mcp`" as an evaluated alternative with a
    reuse split, correct the Plannotator rejection, and explain the transport
    reversal.

### 13. The "no Google imports" core is Google-shaped **[design]**

*   **Where:** Components 4 (206–211), Overview (22–24), reference model
    (244–248), Non-Goals (106).
*   **Flaw:** The reference model is defined in Google terms (`tabId`, Google's
    UTF-16 indices, revision-bound re-anchoring), and operations are constrained
    against it. A second host would have to reproduce Google's tab tree and
    indexing.
*   **Change:** Either define the model in host-neutral terms with the Google
    adapter doing the conversion, or drop the multi-host framing and describe the
    core as Google-shaped for now.

### 14. The "new standalone repository" prior decision is silently reversed **[design, zoom-out]**

*   **Where:** Overview (22–24), Repository layout (309–329).
*   **Flaw:** A prior accepted fact says the application lives in a new standalone
    repository. This design places it inside `ldocs/` and refuses to share the
    runtime it copies, without recording the reversal.
*   **Change:** Record the reversal and its rationale, or follow the prior
    decision.

### 15. Core Principle not satisfiable: transport and write-conflict handling left open **[structural]**

*   **Where:** Open Questions (111–123).
*   **Flaw:** Transport and write-conflict handling are architectural decisions,
    not open details, and the spec is not decision-complete.
*   **Change:** Resolve them in-spec, or annotate each open question with an owner
    and a decision point.

### 16. Subjective or unmeasurable language **[style]**

*   "expensive and lossy" (50) — replace with "has three costs:".
*   "the most expensive parts" (339) — replace with "the largest components to
    build and maintain".
*   "makes slices honest" (367–369) — replace with "is simpler, because the agent
    can always request more".
*   "Honest attribution" (376) — delete; the measurable claim is already stated.
*   "shallow and constraining" (403–404) — give the mechanism.
*   "The companion is additive" (429) — keep only "It does not modify the parked
    editor."
*   "fewer tokens per representative document task" (94–95) — point to the fixed
    task set.
*   "a thin read/write API window" (29–30) — replace with "a limited read/write
    API".
*   "the conversation about the document" (20) — replace with "private comment
    threads".
*   Filler in the core rationale (210–211) — tighten.

### 17. Undefined load-bearing jargon **[style, comprehension]**

*   "M0 setup" (196) — inline the concrete setup or reference the files.
*   "DRI" (379) — expand or replace with plain meaning.

## 🟢 Nit

### 18. Structural nits **[structural]**

*   `### The current workaround` (42) uses sentence case while siblings use title
    case.
*   `## Technical Plan (Architecture)` (162) diverges from the standard's
    "Proposed Architecture".
*   `## The Problem` (26) diverges from "Problem Statement".
*   `**Task.**`, `**Read.**`, `**Write.**`, `**Publish.**` (261–287) act as
    subheadings but are bold paragraphs; promote to `####` or accept as run-ins.
*   `## Additional Resources` and `## Future Improvements` are outside the
    standard's area list; no change required.

### 19. Style nits **[style]**

*   Passive constructions hide the actor (200–201, 240–241, 246–248). Name the
    daemon or mirror store.
*   Terminology drift for the local copy: "local copy", "full local mirror",
    "complete local mirror" (13, 65, 72). Pick "local mirror".
*   Acronyms not expanded on first use: CUJ, SSE, MCP, NDJSON, CRDT, CORS, ADC.
*   Mild hyperbole: "the moment anyone edits the Doc" (59).
*   "canonical" unglossed (17, 232).

### 20. Design nits **[design, comprehension]**

*   `structuralPath` undefined and partly redundant with `tabId` (244).
*   Audit log growth is unbounded (222–224, 237); state a rotation policy.
*   Additional Resources paths do not resolve from the repo (433–445).
*   Suggestion-mode unsupported operations surface as raw Google errors;
    pre-validate and return a structured rejection.
*   Acronyms used before definition.

## Reviewer confidence notes

*   **egm-design:** Findings 4 and 9 rest on Google's published Docs and Drive API
    behavior, verified. Findings 1–3, 6–8, 10, 12–14 are internal-consistency and
    enforcement-gap findings. Did not read every file under `bin/gdocs-mcp/src`, so
    the reuse split in finding 12(a) is indicative.
*   **egm-structural:** Audited lines 1–456 only. Heading hierarchy, the single
    table, and all code fences are mechanically sound; the only standard failure
    is finding 5.
*   **egm-style:** Severity of finding 6 assumes "parked editor" is genuinely
    undefined for a fresh reader; if a linked goals doc defines it, it downgrades
    to a cross-reference nit.
