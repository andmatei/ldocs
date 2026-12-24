# ldocs Companion — Concepts Brief (Finalized)

* **Author:** andmatei
* **Date:** 2026-12-24
* **Status:** Locked for PR 1 Design & Implementation

## Overview

An engineer-focused Google Docs companion built as a **Chrome Manifest V3 Side Panel** paired with an **optional local bridge** (`127.0.0.1`, using `gcloud` ADC). Unlike Glean's closed sidebar, it lets engineers connect **any** local coding agent or script (`opencode`, `claude`, `codex`, local repo tools) alongside **registered remote specialist agents** (such as `ipa-skills` running on Sage or a hosted agent on Magenta) directly to the open Google Doc — all writing back through one surgical Google Docs API v1 engine (`insertComment`, `addCommentReply`, `updateCommentPost`, and formatting-preserving word-diff `writeMode: SUGGEST`).

## Phased Rollout

1. **PR 1 — Local Companion (this milestone):** Chrome MV3 Side Panel + local `gcloud` bridge (`TokenProvider` seam ready for future `chrome.identity` OAuth), surgical Docs API engine with Tab→Heading tree chunking, multi-agent local identity manager, warm per-Doc OpenCode sessions (`--session` / `--fork`, 10-minute idle TTL, paragraph-diff injection), thin 4-tool read-only Docs MCP for connecting running sessions, private staging UI, and optional `@<handle>` native comment watcher (cheap `comments.list` polling + `👀 Working…` → in-place `updateCommentPost`).
2. **PR 2 — Remote Agent Catalog, Tags & Bot Allowlist:** Register remote HTTP/SSE agents alongside local identities in the same side panel, filter by tags (`ipa`, `apix`, `security`), add explicit confirmed Doc sharing for bot emails (`drive.permissions.create` defaulting to Reader + private staging, with automatic compact-snapshot fallback when the user cannot share the Doc), and support thin protocol adapters (`generic-http`, `sage-mastra`, `magenta`).
3. **Validation order for remote agents:** Test PR 2 first against the `ipa-skills` (`apiFactory`) Mastra agent running locally on Sage (`localhost`), then deploy and connect a remote agent on Magenta (Atlas Agent Engine).

## Goals vs. Non-Goals

### In-Scope Goals
* Provider-agnostic Chrome MV3 side panel scoped to Google Docs (no separate localhost web portal).
* Multi-agent identity management in the side panel (local profiles with handles, harnesses, modes, tags; remote catalog entries in PR 2).
* On-demand, revision-keyed Tab→Heading tree chunking (plus paragraph-window overflow and `search_doc`, no single-doc vector RAG).
* Private staging by default: edit, drop, or post individual items as native `insertComment` or word-diff `writeMode: SUGGEST` with `requiredRevisionId` and pre-post re-anchoring.
* Warm per-Doc OpenCode sessions with `--fork` per thread and 10m idle TTL (plus MCP attachment for already-running sessions).
* Optional `@<handle>` native comment triggers with `👀 Working…` in-place updates.

### Out-of-Scope Non-Goals
* Replacing Glean for general company-wide Q&A or non-engineer workflows.
* A local document renderer or own-format editor (root `src/` Lexical editor stays parked and untouched).
* Continuous full-document background polling.
* Running `opencode` CLI inside Kubernetes pods for Doc-only remote agents (remote agents run natively on Sage/Mastra or Magenta/LangGraph).
* Single-document vector/embedding RAG.
* Automatic silent Doc sharing with remote bots or unreviewed public bot posting by default (keeps `10gen/mothra` reviewer tracking clean).

## Key Decisions
1. **Auth seam:** Local `gcloud` ADC bridge first (zero Workspace OAuth review blocker); isolate token lookup behind a `TokenProvider` seam so standalone `chrome.identity` OAuth can be added later without changing the panel or Docs engine.
2. **Local bridge is optional at the architecture level:** Remote agents (PR 2) call HTTPS directly; local CLI agents require the local bridge because of Chrome's process sandbox.
3. **Docs API write safety (verified in throwaway spikes & `10gen/doc-reviews`):** Agents emit semantic quotes, never raw UTF-16 offsets. At post time, re-fetch latest revision, map clean text ↔ `SUGGESTIONS_INLINE` UTF-16 runs, compute minimal word-level diffs, verify `commentUpdateState === "ALL_SAVED"`, and downgrade edits overlapping chips/open suggestions/tables to anchored comments.
4. **Doc memory:** Immutable upstream artifacts (approved PDs, approved Scopes, closed `WRITING` tickets pinned per Doc) loaded once into the base session — not a free-form scratchpad DB.
5. **Supersedes:** Formally supersedes the 2026-12-02 draft in `companion/docs/designs/companion.md` and replaces the throwaway prototypes in `companion/spikes/`.
