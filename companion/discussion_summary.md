# ldocs Companion — Discussion Summary

## Problem

Engineers run coding agents (Codex, Claude, and others) to help write and review
documents, but the documents their teams actually use live in Google Docs. Today
an agent can only reach a Google Doc through a thin read/write API window: it has
no local model of the document, no review loop, and no way to propose a change
without either committing it or leaving a comment every collaborator can see.
There is no permission boundary between "the agent suggests" and "the agent
commits," and no record of which agent did what.

## What we are building

A local companion to Google Docs. The Google Doc stays canonical. A local daemon
holds the Google credentials, keeps a full local mirror of the document, and
exposes three permission modes to local CLI agents. The engineer keeps working in
Google Docs; the companion runs beside it.

## Decisions made

1. **Approach A — Google-canonical companion.** The Doc is the real one; we add
   the agent layer plus a local mirror. Google renders the document and owns
   suggestions and comments, so all three modes are native. A local replica that
   re-implements Google Docs (Approach C) was rejected for now: it is the
   expensive part and it loses Google's native suggestion and comment features.
2. **Full local mirror, not task-scoped projection.** The daemon stores a
   complete copy of the Doc so the agent can read anything. Reads still happen in
   slices because of context limits, but no fragment is unreachable.
3. **Structure comes from the Doc itself.** Tabs, heading levels, and UTF-16
   ranges provide hierarchy and stable references. No separate section model is
   invented.
4. **Three permission modes**, granted per agent per document:
   - **Author** — direct edits (`writeMode: EDIT`), including tabs, named ranges,
     and headers that suggestion mode refuses.
   - **Suggestion** — proposed edits (`writeMode: SUGGEST`), never committed;
     accepting requires edit access the agent does not hold.
   - **Reviewer** — comments only, private first.
5. **Tasking happens in the companion panel**, with Google comments as a second
   entry point.
6. **Private by default.** The agent's conversation, reasoning, and comment
   history stay local. Nothing reaches Google until the engineer publishes it.
   The *work* still lands in the shared Doc; the *conversation* does not.
7. **Agent work is attributed to the engineer.** One Google identity. The engineer
   is the DRI of their work regardless of which agent produced it. Agent identity
   (handle, session, status) is local-only and recorded in a local audit log,
   because Google's revision history will not show it.
8. **Enforcement lives in the daemon.** The daemon holds the token and applies the
   mode. Agents never receive the token.
9. **Repository.** The companion is built in the existing `ldocs` repository under
   a `companion/` folder. The own-format editor is parked.

## Non-goals

- A local document editor or a replica of Google Docs.
- Per-agent Google accounts.
- Embedded agent chat or attachment to an arbitrary running agent session.
- Real-time multi-user collaboration inside the companion.
- Automatic background polling of Google in the first release.

## Open questions

- **Transport**: Chrome extension side panel plus an installed native-messaging
  host, versus a localhost page the engineer opens beside the Doc.
- **Authentication**: MongoDB-internal `gcloud` Application Default Credentials
  for the first release.
- **Default mode** and who can raise an agent's mode.
- **Mirror refresh policy**: when the local copy is refreshed and how staleness is
  surfaced.
- **Distribution**: how the daemon and any extension are installed and updated.
- **Write conflict handling** for author mode against a Doc other people are
  editing live.
