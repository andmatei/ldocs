# ldocs Companion (PR 1 — Local Companion)

Chrome Manifest V3 side panel + local `gcloud` ADC bridge for connecting local coding agents (`opencode`, `claude`, `codex`, custom scripts) directly to Google Docs with private staging, native anchored comments (`insertComment`), and formatting-preserving tracked suggestions (`writeMode: SUGGEST`).

## Prerequisites

- Node.js 22+ and `pnpm`
- Google Cloud CLI authenticated with Drive/Docs ADC:
  ```bash
  gcloud auth login --update-adc --enable-gdrive-access
  ```

## Build & Start

```bash
pnpm install
pnpm --filter ldocs-companion build
pnpm --filter ldocs-companion start
```

The bridge binds strictly to `http://127.0.0.1:43120` (override with `LDOCS_COMPANION_PORT`) and prints a one-time 64-character hex **pairing token** stored in `install.json` (`0600`).

## Load the Chrome MV3 Side Panel

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `companion/dist/extension`.
3. Open any Google Doc, click the **ldocs Companion** toolbar icon, and paste the pairing token from your terminal.

## Attach an Existing OpenCode Session via MCP

Add the local Docs MCP server to `~/.config/opencode/opencode.json` (also copyable from the side panel's **Attach Existing via MCP** button):

```json
{
  "mcp": {
    "ldocs-companion": {
      "type": "local",
      "command": ["pnpm", "--filter", "ldocs-companion", "mcp"]
    }
  }
}
```

Any running OpenCode session can then call `doc_list_open`, `doc_get_outline`, `doc_read_section`, `doc_search`, and `doc_stage_proposal` (optional env vars: `LDOCS_COMPANION_AGENT`, `LDOCS_COMPANION_MODE=reviewer|suggestion`).

## Verification

```bash
pnpm --filter ldocs-companion test
pnpm --filter ldocs-companion typecheck
pnpm --filter ldocs-companion lint
pnpm --filter ldocs-companion build
```
