# Web Platform & Chrome Extension Review — ldocs Companion

*   **Reviewer:** agent session using the `chrome-extensions` and `modern-web-guidance` skills
*   **Date:** 2026-12-02
*   **Scope:** `companion/docs/designs/companion.md` (current draft), focused on the web-facing surfaces: the companion panel (localhost UI) and the Chrome extension side panel. Backend, MCP, mirror, and Google-adapter sections are out of scope.
*   **Method:** the `chrome-extensions` skill (Manifest V3 checklist and references) and the `modern-web-guidance` skill (Chrome/MDN/Edge/Firefox-stewarded guide corpus, skill version `2026_11_26-0b45137d`). Guides retrieved: dialog, validate-input-after-interaction, dark-mode, responsive-design, persistent-toast-notifications, accessibility, forms, sanitize-untrusted-html, security, html.
*   **Status:** review of the draft. Findings folded into the design on 2026-12-02 (revision: continuous refresh, session connector, task-queue removal).

## Summary

The design is sound on the hard parts (credential boundary, revision-guarded writes) but under-specifies both web surfaces. The extension paragraph (Transport, L376–382) hides three decisions that break a naive implementation — panel open trigger, tab URL access, and extension↔daemon auth — and the panel is specified as component props, not behaviors, so accessibility, theming, and input handling are unpinned. No finding contradicts the architecture; all are additive decisions to fold in.

Top findings: E1 (no side-panel open trigger), E2 (`activeTab` cannot read the Doc URL from a side panel), E4/E5 (auth and embed-vs-bundle unspecified), W2 (panel accessibility unpinned), W7 (agent-authored text must be treated as untrusted).

## Part A — Chrome extension (side panel / session connector)

### E1. No open trigger for the side panel — High

The design says the extension "opens the localhost UI in the side panel" (L379), but a `side_panel` manifest entry alone does not make the panel openable. Chrome requires an explicit trigger.

**Recommendation:** pick one in the design: `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` — note the property is `openPanelOnActionClick`, not the "Icon" variant, which throws and silently kills the service worker — and do not also define `default_popup`; or `chrome.action.onClicked` + `chrome.sidePanel.open()`. Consider scoping the panel to Docs tabs with `chrome.sidePanel.setOptions({ tabId, enabled })`.

### E2. "Passes the active Doc URL" cannot use `activeTab` — High

A button click inside a side panel is not a direct user gesture for `activeTab`. Without the `tabs` permission, `tab.url` silently returns `undefined`.

**Recommendation:** declare `permissions: ["tabs"]` to read the active tab URL, and — if a content script reads the Doc instead — `host_permissions` scoped to `https://docs.google.com/*` (not `<all_urls>`). Track tab switches with `chrome.tabs.onActivated`/`onUpdated`: the side panel persists per window across tab switches, so "the current doc" needs an owner.

### E3. Connection and state lifetime — High

The panel's live data arrives over SSE from the daemon. A service worker terminates after ~30s idle, so neither the SSE connection nor session state can live in the SW.

**Recommendation:** the side panel document (persistent while open) owns the SSE/loopback connection; the SW stays thin (open the panel, relay tab events). State that must survive a SW restart goes in `chrome.storage` (`storage.session` for ephemeral); timers use `chrome.alarms` (minimum 0.5 minutes), never `setTimeout`/`setInterval`.

### E4. Extension↔daemon authentication is unspecified — High

The daemon "validates `Host` and `Origin`, and leaves permissive CORS off" (L730–731) and mutating routes need the per-install secret. The extension is a distinct origin (`chrome-extension://<id>`); how it authenticates, and how the daemon treats that origin, are both undefined.

**Recommendation:** pin (a) the secret delivery path — the daemon hands the secret to the extension only after an Origin check, or the embedded page stays same-origin with the daemon and never needs it; (b) the daemon's origin allowlist including the extension origin; (c) extension access to the loopback origin — either `host_permissions` for it (match patterns ignore ports) or a narrow `Access-Control-Allow-Origin` for the extension origin.

### E5. "Opens the localhost UI in the side panel": embed or bundle — High

Two implementations with different consequences:

*   **iframe embed** — the daemon must allow framing by the extension origin (`frame-ancestors`, a deliberate exception to the default `'none'`); the iframe is cross-origin, so no DOM access — the active Doc URL must go via `postMessage` with strict `event.origin` validation; and the embedded page has no `chrome.*` APIs.
*   **bundled UI** — the extension ships its own panel talking to the daemon API (this is how `conn`/Forge does it); the localhost page then becomes a diagnostics/dev surface, or a duplicate UI to keep in sync.

The design currently says both "opens the localhost UI in the side panel" (L379) and "Replace the localhost page with the extension shell" (L803). Pin which.

**Recommendation:** bundle the panel UI in the extension and keep the localhost page as the diagnostics surface; or, if embedding, write the CSP and the postMessage contract into the design.

### E6. Distribution decision has MV3 consequences — Medium

Open question L119. If the extension ships via the Chrome Web Store (even unlisted), it needs per-permission justifications (the `tabs` permission draws review scrutiny), a privacy policy, and screenshots; enterprise force-install via policy avoids the store. Decide before implementation, and keep the `CHROMEWEBSTORE.md` workflow in the plan if going to the store.

### E7. Session spawning belongs to the daemon — Medium (design addition)

The discussed "spawn an agent session" feature is OS-level work. The extension can only call daemon endpoints; the daemon owns process spawning, MCP shim wiring, and the agent registry. State this boundary in the design (extension = UI; daemon = OS actions), consistent with the credential boundary.

### E8. Session-connector details to pin — Medium (design addition)

When the connector is written into the design: the session list UI, spawn templates (which agents, their commands), how a spawned session gets the shim (ACP where supported; command + env otherwise), and the panel's behavior when the daemon is down.

## Part B — Companion panel (web platform)

### W1. Destructive confirmations: native `<dialog>` — Medium

Pause/disconnect and mode changes are consequential; the design does not say how they confirm. Use `<dialog>` + `showModal()` — focus containment, `Esc`, top layer, and `::backdrop` come free — with `closedby="any"` for light dismiss where wanted, `<form method="dialog">` for buttons, and `autofocus` on the safe action. No hand-rolled focus traps, no `role="dialog"` on a native modal.

### W2. The panel is a control surface; accessibility is unpinned — High

The panel decides what agents may do — it must be keyboard-operable and screen-reader coherent. Pin: semantic landmarks and heading order, real `<button>`s with accessible names (icon buttons need labels), visible `:focus-visible`, targets at least 24×24 CSS px, and no color-only status for mode / online-offline. Add a keyboard-only pass to the test plan.

### W3. Live updates need an announcement policy — Medium

SSE drives comments, tasks, agent status, and mirror refresh. Centralize one polite and one assertive live region; announce meaningful changes only (not "loading"); debounce high-frequency regions; never announce into inert DOM while a dialog is open. Use `popover="manual"` toasts in a named region for non-critical confirmations ("agent paused"), with a visible close button; keep auth/session failures assertive or as a persistent banner.

### W4. Forms: pairing input and task prompt — Medium

Pairing takes a URL: native `type="url"` + `required`, `:user-invalid` for post-interaction errors, hint above the field, error linked via `aria-describedby` only while invalid, focus the first invalid field on submit, and do not disable the submit button. The task prompt: real `<label>`, `font: inherit`, at least 1rem, 48px targets on coarse pointers.

### W5. Theming — Low/Medium

Declare `<meta name="color-scheme" content="light dark">` and `:root { color-scheme: light dark }` with `light-dark()` tokens so native controls, scrollbars, and the canvas follow the system — important in a side panel beside a themed browser. If the panel is iframed, Safari will not inherit the embedder's scheme: pass the theme explicitly (query parameter or `postMessage`).

### W6. Layout: container-first — Medium

The same panel renders ~320–400px wide in the side panel and wide in a tab. Use container queries / size-aware styling rather than viewport breakpoints; dynamic viewport units; `clamp()` typography. This also keeps the panel usable when the user resizes it (the side panel is user-resizable).

### W7. Agent-authored text is untrusted — High

Threads, task prompts, and activity entries contain model/agent-authored text. Render with `textContent`; if markdown or HTML rendering is wanted, sanitize with `setHTML()` (Sanitizer API) and a DOMPurify fallback loaded only when native support is missing. Never `innerHTML` raw agent output — that is XSS in the engineer's authenticated browser, and a misbehaving agent should not be able to script the panel.

### W8. Panel security posture — Medium

Greenfield app: ship the enforced set — CSP with nonces/hashes and `'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors` per E5, `require-trusted-types-for 'script'`; plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a `Permissions-Policy` that disables unused features. SSE (EventSource) is fine and already chosen; validate `Origin` on the events route, as the design already requires for mutating routes.

## Part C — In-flight changes not yet in the document

Discussed Dec 1–2 and not yet folded into `companion.md`: the extension as the session connector (connect/spawn agent sessions), continuous refresh (background revision poll), and cutting the task queue. E7/E8 anticipate the first; W1–W8 apply to the panel either way. Re-run this review after the fold-in; the extension findings (E1–E6) become build-relevant the moment the extension is scheduled.

## Appendix — guides retrieved

Modern Web Guidance (`--skill-version 2026_11_26-0b45137d`): `dialog`, `validate-input-after-interaction`, `dark-mode`, `responsive-design`, `persistent-toast-notifications`, `accessibility`, `forms`, `sanitize-untrusted-html`, `security`, `html`.

Chrome Extensions skill references read: `SKILL.md`, `references/extensions/side-panel.md`, `references/extensions/permissions.md`, `references/extensions/service-worker.md`, `references/extensions/csp-sandbox.md`.
