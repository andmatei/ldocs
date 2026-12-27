# ldocs Companion — Slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pair a Google Doc, keep a complete local mirror of it, expose it to a CLI agent over MCP, and let that agent create private comment threads the companion panel displays.

**Architecture:** One loopback Node daemon owns the Google credential, the mirror, and the agent permission gate. A stdio MCP shim the agent launches talks to the daemon over authenticated loopback HTTP. The panel is a React page the daemon serves from the same origin. The agent core has no Google imports and reaches the document only through a `DocumentHost` interface, so tests run against a fake host.

**Tech Stack:** TypeScript, Node 24+, Fastify + `@fastify/vite`, React, Vite, Zod, `googleapis`, `@modelcontextprotocol/sdk`, Vitest, Playwright, pnpm.

**Spec:** `companion/docs/designs/companion.md`

## Global Constraints

- Every path from Task 2 onward is relative to `companion/`. Tasks 1 is the only task that touches repository-root files.
- `src/core/**` must not import `src/google/**`, `src/daemon/**`, `src/mcp/**`, `src/ui/**`, `react`, or `react-dom`.
- The daemon binds `127.0.0.1` only, and validates `Host` and `Origin`.
- The per-install secret file is written with mode `0600`.
- Port rule: default `43120`, `LDOCS_COMPANION_PORT` overrides, `0` (OS-assigned) in tests, persisted in `install.json`.
- `auditMaxBytes` default is `10485760`.
- Default agent mode is `reviewer`.
- Anchor re-anchor context window is 32 UTF-16 units on each side, whitespace-normalized, case-sensitive. A match is unique only if exactly one candidate matches.
- `documents.get` uses `includeTabsContent=true` and `suggestionsViewMode: "SUGGESTIONS_INLINE"`.
- `package.json` pins every version; shared packages match the root `ldocs/package.json`; the `zod` major matches the `@modelcontextprotocol/sdk` peer range.
- Node engine `>=24`.

## Review Focus

- **A `batchUpdate` with no comment or suggestion request returns `commentUpdateState: NO_UPDATES_REQUESTED`.** A reasonable person expects a successful plain edit to report success; treating only `ALL_SAVED` as success would fail every author-mode edit. Pinned in Task 10.
- **Google UTF-16 offsets differ from JavaScript string offsets for non-BMP characters (emoji).** A reasonable person expects a reference built from a Google range to select the same text in the mirror. Pinned in Task 7.
- **Duplicate quoted text after a refresh.** A reasonable person expects an ambiguous anchor to be marked `orphaned`, never attached to a similar passage. Pinned in Task 8.
- **A write against a stale revision.** A reasonable person expects the write to be rejected, not silently rebased. Pinned in Task 11 (write path lands in Slice 2; Slice 1 pins the `DocumentHost` rejection contract).
- **An empty document, or a document with a single empty tab.** A reasonable person expects an empty outline and no crash, not a thrown error from a missing range. Pinned in Task 7.

---

## Task 1: Workspace membership and package scaffolding

**Files:**
- Create: `companion/package.json`, `companion/tsconfig.json`, `companion/tsconfig.server.json`, `companion/vite.config.ts`, `companion/vitest.config.ts`, `companion/playwright.config.ts`, `companion/eslint.config.js`, `companion/README.md`, `companion/index.html`
- Modify: `pnpm-workspace.yaml`, `eslint.config.js`, `README.md`, `tests/architecture/boundaries.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: a `ldocs-companion` workspace package with `build`, `test`, `lint`, `typecheck`, `format:check` scripts; a `companion/` directory excluded from the root ESLint run.

- [ ] **Step 1: Update the root boundaries test**

In `tests/architecture/boundaries.test.ts`, replace the assertion that the workspace has no `packages:` key with one that asserts the workspace has exactly one member, `companion`.

```ts
it('declares the companion as the only workspace member', () => {
  const workspace = readFileSync('pnpm-workspace.yaml', 'utf8');
  expect(workspace).toMatch(/^\s*packages:\s*$/m);
  expect(workspace).toMatch(/^\s*-\s*["']?companion["']?\s*$/m);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test tests/architecture/boundaries.test.ts`
Expected: FAIL — `pnpm-workspace.yaml` has no `packages:` key.

- [ ] **Step 3: Add the workspace member and the package files**

In `pnpm-workspace.yaml`, add alongside the existing `allowBuilds` key:

```yaml
packages:
  - companion
```

Create `companion/package.json` named `ldocs-companion`, `private: true`, `type: "module"`, `engines.node: ">=24"`, with pinned dependencies: runtime `fastify`, `@fastify/vite`, `zod`, `googleapis`, `@modelcontextprotocol/sdk`, `react`, `react-dom`; dev `typescript`, `tsx`, `vite`, `@vitejs/plugin-react`, `vitest`, `@playwright/test`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-import-x`, `globals`, `@types/node`, `@types/react`, `@types/react-dom`, `prettier`. Pin `zod` to the major the installed `@modelcontextprotocol/sdk` declares as its peer. Match the root `ldocs/package.json` versions for packages both use. Scripts: `dev` (`tsx watch src/daemon/main.ts --dev`), `build`, `start`, `test` (`vitest run`), `test:e2e` (`playwright test`), `lint` (`eslint .`), `typecheck`, `format`, `format:check`.

Create `companion/tsconfig.json` (browser and UI: `lib` includes DOM, `moduleResolution: "Bundler"`, `jsx: "react-jsx"`, `noEmit`, `include: ["src/ui", "src/core"]`), `companion/tsconfig.server.json` (Node: emits to `companion/dist`, `include: ["src/core", "src/google", "src/mirror", "src/daemon", "src/mcp"]`), `companion/vite.config.ts` (React plugin and the `@fastify/vite/plugin`, `root: __dirname`), `companion/vitest.config.ts` (`include: ["tests/**/*.test.ts"]`, `exclude: ["tests/e2e/**"]`), `companion/playwright.config.ts`, `companion/eslint.config.js` (the editor's baseline plus a `no-restricted-imports` rule for `src/core/**` against `src/google/**`, `src/daemon/**`, `src/mcp/**`, `src/ui/**`, `react`, `react-dom`), `companion/README.md`, and `companion/index.html` (`<div id="root">` plus `<script type="module" src="/src/ui/main.tsx">`).

In the root `eslint.config.js`, add `companion/**` to the ignore list. In the root `README.md`, note that the repository holds the parked editor at the root and the companion under `companion/`.

- [ ] **Step 4: Run the boundaries test and the root gate**

Run: `pnpm test tests/architecture/boundaries.test.ts && pnpm verify`
Expected: PASS, and the root gate stays green.

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml eslint.config.js README.md tests/architecture/boundaries.test.ts companion
git commit -m "feat(companion): scaffold the companion workspace package"
```

---

## Task 2: Core contracts (types only)

**Files:**
- Create: `companion/src/core/operations.ts`, `companion/src/core/document-host.ts`, `companion/src/core/agents.ts`, `companion/src/core/audit.ts`
- Test: `companion/tests/core/contracts.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `Reference`, `Mark`, `FormattingPolicy`, `Operation` (from `operations.ts`); `ReadResult`, `ApplyResult`, `DocumentHost` (from `document-host.ts`); `Agent`, `Mode` (from `agents.ts`); `AuditRecord` (from `audit.ts`).

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import type { Operation } from '../../src/core/operations.js';

describe('Operation union', () => {
  it('accepts a replace against a reference', () => {
    const operation: Operation = {
      kind: 'replace',
      range: {
        tabId: 't.1', structuralPath: [0, 1], startIndex: 5, endIndex: 9,
        quotedText: 'text', prefix: 'a ', suffix: ' b',
      },
      text: 'replacement',
    };
    expect(operation.kind).toBe('replace');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test contracts`
Expected: FAIL — cannot resolve `../../src/core/operations.js`.

- [ ] **Step 3: Write the types**

Copy the `Reference`, `Mark`, `FormattingPolicy`, and `Operation` types verbatim from the spec's Interfaces section into `companion/src/core/operations.ts`, with `export` on each. Copy `ReadResult`, `ApplyResult`, and the `DocumentHost` interface into `companion/src/core/document-host.ts`. Copy the `Mode` union and the `Agent` shape into `companion/src/core/agents.ts`. Copy `AuditRecord` into `companion/src/core/audit.ts`. No runtime code.

- [ ] **Step 4: Run the test and the typecheck**

Run: `pnpm --filter ldocs-companion test contracts && pnpm --filter ldocs-companion typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/core companion/tests/core/contracts.test.ts
git commit -m "feat(companion): add the core contract types"
```

---

## Task 3: Permission policy and the mode gate

**Files:**
- Create: `companion/src/core/policy.ts`
- Test: `companion/tests/core/policy.test.ts`

**Interfaces:**
- Consumes: `Operation` from Task 2; `Mode` from Task 2.
- Produces: `Action` (`{ kind: "operation"; operation: Operation } | { kind: "comment" } | { kind: "reply" } | { kind: "resolve" }`), `checkGrant(mode: Mode, action: Action): { allowed: true } | { error: "mode-refused"; mode: Mode; action: Action }`, and `DEFAULT_MODE: Mode`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { checkGrant, DEFAULT_MODE } from '../../src/core/policy.js';

const comment = { kind: 'comment' } as const;
const createTab = { kind: 'operation', operation: { kind: 'create-tab', title: 'T' } } as const;
const insert = { kind: 'operation', operation: {
  kind: 'insert', at: { tabId: 't', structuralPath: [], startIndex: 1, endIndex: 1,
  quotedText: '', prefix: '', suffix: '' }, text: 'x' } } as const;

describe('checkGrant', () => {
  it('defaults to reviewer', () => expect(DEFAULT_MODE).toBe('reviewer'));
  it('lets a reviewer comment', () => expect(checkGrant('reviewer', comment)).toEqual({ allowed: true }));
  it('refuses a reviewer edit', () => expect(checkGrant('reviewer', insert)).toMatchObject({ error: 'mode-refused' }));
  it('lets a suggestion insert', () => expect(checkGrant('suggestion', insert)).toEqual({ allowed: true }));
  it('refuses a suggestion tab', () => expect(checkGrant('suggestion', createTab)).toMatchObject({ error: 'mode-refused' }));
  it('lets an author create a tab', () => expect(checkGrant('author', createTab)).toEqual({ allowed: true }));
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test policy`
Expected: FAIL — cannot resolve `../../src/core/policy.js`.

- [ ] **Step 3: Implement `policy.ts`**

Define `DEFAULT_MODE = 'reviewer'`. Encode the spec's action matrix as a lookup: comment, reply, and resolve are allowed in every mode; `insert`, `delete`, `replace`, and `format` are allowed in `suggestion` and `author`; `create-tab` and `create-named-range` are allowed in `author` only. `checkGrant` returns `{ allowed: true }` or `{ error: 'mode-refused', mode, action }`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test policy`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/core/policy.ts companion/tests/core/policy.test.ts
git commit -m "feat(companion): add the permission policy and mode gate"
```

---

## Task 4: Core boundary test

**Files:**
- Test: `companion/tests/architecture/core-boundaries.test.ts`

**Interfaces:**
- Consumes: the `src/core/**` files from Tasks 2–3.
- Produces: an enforced invariant that `src/core/**` has no Google, daemon, MCP, UI, or React imports.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const forbidden = [/from '.*google\//, /from '.*daemon\//, /from '.*mcp\//, /from '.*ui\//, /from 'react/];

describe('core boundaries', () => {
  it('has no forbidden imports', () => {
    const dir = new URL('../../src/core/', import.meta.url).pathname;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8');
      for (const pattern of forbidden) expect(source).not.toMatch(pattern);
    }
  });
});
```

- [ ] **Step 2: Run it to verify it passes for the right reason**

Run: `pnpm --filter ldocs-companion test core-boundaries`
Expected: PASS. Temporarily add `import 'react'` to `policy.ts` and confirm the test FAILS, then remove it.

- [ ] **Step 3: Commit**

```bash
git add companion/tests/architecture/core-boundaries.test.ts
git commit -m "test(companion): enforce the core import boundary"
```

---

## Task 5: Mirror bundle and atomic writes

**Files:**
- Create: `companion/src/mirror/bundle.ts`
- Test: `companion/tests/mirror/bundle.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `writeJsonAtomic(path: string, value: unknown): Promise<void>`, `readJson<T>(path: string): Promise<T>`, `writeNdjsonLine(path: string, value: unknown): Promise<void>`, and `SCHEMA_VERSION = 1`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeJsonAtomic, writeNdjsonLine } from '../../src/mirror/bundle.js';

describe('bundle', () => {
  it('round-trips json atomically', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bundle-'));
    const path = join(dir, 'manifest.json');
    await writeJsonAtomic(path, { schemaVersion: 1, title: 'T' });
    expect(await readJson(path)).toEqual({ schemaVersion: 1, title: 'T' });
  });
  it('appends ndjson lines', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bundle-'));
    const path = join(dir, 'audit.ndjson');
    await writeNdjsonLine(path, { a: 1 });
    await writeNdjsonLine(path, { a: 2 });
    const lines = (await readFile(path, 'utf8')).trim().split('\n');
    expect(lines.map((l) => JSON.parse(l).a)).toEqual([1, 2]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test bundle`
Expected: FAIL — cannot resolve `../../src/mirror/bundle.js`.

- [ ] **Step 3: Implement `bundle.ts`**

`writeJsonAtomic` writes to `<path>.tmp`, flushes, then renames over `<path>`. `readJson` reads and parses, throwing on a schema-version mismatch. `writeNdjsonLine` appends one JSON line plus `\n`. Export `SCHEMA_VERSION = 1`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test bundle`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/mirror/bundle.ts companion/tests/mirror/bundle.test.ts
git commit -m "feat(companion): add the mirror bundle primitives"
```

---

## Task 6: Mirror store

**Files:**
- Create: `companion/src/mirror/store.ts`
- Test: `companion/tests/mirror/store.test.ts`

**Interfaces:**
- Consumes: `bundle.ts` from Task 5; `AgentRegistry`, `Manifest`, `Install`, `AuditRecord` shapes from the spec's Persisted schemas section.
- Produces: `MirrorStore` with `open(dataDir: string)`, `install(): Promise<Install>`, `saveInstall(value: Install): Promise<void>`, `manifest(documentId: string): Promise<Manifest>`, `saveManifest(value: Manifest): Promise<void>`, `agents(documentId: string): Promise<AgentRegistry>`, `saveAgents(documentId: string, value: AgentRegistry): Promise<void>`, `threads(documentId: string): Promise<ThreadStore>`, `appendAudit(documentId: string, record: AuditRecord): Promise<void>`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MirrorStore } from '../../src/mirror/store.js';

describe('MirrorStore', () => {
  it('round-trips the install file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'store-'));
    const store = await MirrorStore.open(dir);
    await store.saveInstall({ schemaVersion: 1, secret: 's', port: 43120 });
    expect((await store.install()).secret).toBe('s');
  });
  it('round-trips a manifest and agent registry', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'store-'));
    const store = await MirrorStore.open(dir);
    await store.saveManifest({ schemaVersion: 1, documentId: 'd', title: 'T', url: 'u', revision: 'r', refreshedAt: '2026-11-22T00:00:00Z' });
    await store.saveAgents('d', { schemaVersion: 1, agents: [] });
    expect((await store.manifest('d')).documentId).toBe('d');
    expect((await store.agents('d')).agents).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test store`
Expected: FAIL — cannot resolve `../../src/mirror/store.js`.

- [ ] **Step 3: Implement `store.ts`**

`MirrorStore.open` resolves `<dataDir>/ldocs-companion` and creates it. Document files live under `documents/<documentId>/`. Typed accessors delegate to the bundle primitives. `threads` returns a thread-store object (create, list, reply, resolve, reopen) backed by `comments/local-threads.json`. `appendAudit` appends to `audit.ndjson`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test store`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/mirror/store.ts companion/tests/mirror/store.test.ts
git commit -m "feat(companion): add the mirror store"
```

---

## Task 7: Google conversion and the reference index

**Files:**
- Create: `companion/src/google/convert.ts`, `companion/src/mirror/reference-index.ts`
- Test: `companion/tests/mirror/reference-index.test.ts`, fixture `companion/tests/fixtures/google-document.json`

**Interfaces:**
- Consumes: `Reference` from Task 2.
- Produces: `utf16ToJsOffset(text: string, offset: number): number` and `jsOffsetToUtf16(text: string, offset: number): number` (from `convert.ts`); `buildIndex(doc: unknown): ReferenceIndex` and `ReferenceIndex.resolve(reference: Reference): { start: number; end: number } | null`, `ReferenceIndex.outline(): OutlineEntry[]` (from `reference-index.ts`).

- [ ] **Step 1: Write the failing test**

Create `companion/tests/fixtures/google-document.json`: a `documents.get` response with one document tab containing a heading paragraph, a body paragraph with a bold run, a bulleted list, and a table; plus a second tab. Include one emoji in the body text.

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildIndex } from '../../src/mirror/reference-index.js';
import { utf16ToJsOffset } from '../../src/google/convert.js';

const doc = JSON.parse(readFileSync(new URL('../fixtures/google-document.json', import.meta.url), 'utf8'));

describe('reference index', () => {
  it('lists tabs and headings in the outline', () => {
    const outline = buildIndex(doc).outline();
    expect(outline.some((e) => e.title.length > 0)).toBe(true);
  });
  it('converts a non-BMP character offset', () => {
    expect(utf16ToJsOffset('a😀b', 3)).toBe(2);
  });
  it('returns an empty outline for an empty document', () => {
    expect(buildIndex({ tabs: [{ documentTab: { body: { content: [] } } }] }).outline()).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test reference-index`
Expected: FAIL — cannot resolve the modules.

- [ ] **Step 3: Implement `convert.ts` and `reference-index.ts`**

`convert.ts` walks the raw structures into tab tree, outline, structural paths, and ranges, and owns the UTF-16 to JavaScript-offset conversion (a surrogate pair counts as one JavaScript unit and two UTF-16 units). `reference-index.ts` is the sole index builder; it calls the conversion helpers and resolves a `Reference` to a range and a range to a `Reference`. Handle a document with no tabs or an empty tab without throwing.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test reference-index`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/google/convert.ts companion/src/mirror/reference-index.ts companion/tests/mirror/reference-index.test.ts companion/tests/fixtures/google-document.json
git commit -m "feat(companion): add Google conversion and the reference index"
```

---

## Task 8: Anchor re-anchoring

**Files:**
- Create: `companion/src/mirror/anchors.ts`
- Test: `companion/tests/mirror/anchors.test.ts`

**Interfaces:**
- Consumes: `Reference` from Task 2.
- Produces: `reanchor(reference: Reference, index: ReferenceIndex): Reference` returning `status: "attached" | "remapped" | "orphaned"`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { reanchor } from '../../src/mirror/anchors.js';
import { buildIndex } from '../../src/mirror/reference-index.js';
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(new URL('../fixtures/google-document.json', import.meta.url), 'utf8'));
const ref = (quotedText: string) => ({ tabId: 't.1', structuralPath: [], startIndex: 0, endIndex: 0, quotedText, prefix: '', suffix: '' });

describe('reanchor', () => {
  it('attaches an exact unique match', () => {
    expect(reanchor(ref('unique phrase in fixture'), buildIndex(doc)).status).toBe('attached');
  });
  it('orphans an absent match', () => {
    expect(reanchor(ref('no such text anywhere'), buildIndex(doc)).status).toBe('orphaned');
  });
  it('orphans an ambiguous match', () => {
    const duplicated = 'repeated sentence repeated sentence';
    expect(reanchor(ref('repeated sentence'), buildIndex({ tabs: [{ documentTab: { body: { content: [
      { paragraph: { elements: [{ textRun: { content: duplicated } }] } },
    ] } } }] })).status).toBe('orphaned');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test anchors`
Expected: FAIL — cannot resolve `../../src/mirror/anchors.js`.

- [ ] **Step 3: Implement `anchors.ts`**

Try the exact range first. Then search for the quoted text with a 32-UTF-16-unit context window on each side, whitespace-normalized and case-sensitive. If exactly one candidate matches, return it with `status: "remapped"`; if none or more than one, return the reference with `status: "orphaned"`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test anchors`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/mirror/anchors.ts companion/tests/mirror/anchors.test.ts
git commit -m "feat(companion): add the anchor re-anchoring algorithm"
```

---

## Task 9: Google credential provider

**Files:**
- Create: `companion/src/google/auth.ts`
- Test: `companion/tests/google/auth.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `interface CredentialProvider { getClient(): Promise<AuthClient> }` and `createAdcProvider(scopes: string[]): CredentialProvider`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { createAdcProvider } from '../../src/google/auth.js';

describe('createAdcProvider', () => {
  it('returns a provider whose getClient is a function', () => {
    expect(typeof createAdcProvider(['https://www.googleapis.com/auth/documents']).getClient).toBe('function');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test google/auth`
Expected: FAIL — cannot resolve `../../src/google/auth.js`.

- [ ] **Step 3: Implement `auth.ts`**

Define `CredentialProvider` and implement `createAdcProvider` using `google.auth.getClient({ scopes })` from `googleapis`. `bin/gdocs-mcp/src/auth.ts` is a structural reference for error handling only; the ADC path is new. Do not call the network in the constructor.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test google/auth`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/google/auth.ts companion/tests/google/auth.test.ts
git commit -m "feat(companion): add the Google credential provider"
```

---

## Task 10: Google Docs client

**Files:**
- Create: `companion/src/google/docs-client.ts`
- Test: `companion/tests/google/docs-client.test.ts`

**Interfaces:**
- Consumes: `CredentialProvider` from Task 9.
- Produces: `class DocsClient { constructor(provider: CredentialProvider); get(documentId: string): Promise<unknown>; batchUpdate(documentId: string, requests: unknown[], writeControl: { writeMode: "EDIT" | "SUGGEST"; requiredRevisionId?: string }): Promise<ApplyResult> }`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { interpretBatchResponse } from '../../src/google/docs-client.js';

describe('interpretBatchResponse', () => {
  it('treats a pure edit as success', () => {
    expect(interpretBatchResponse({ commentUpdateState: 'NO_UPDATES_REQUESTED', replies: [] }, { requestedComment: false })).toEqual({ ok: true });
  });
  it('treats a failed comment save as failure', () => {
    expect(interpretBatchResponse({ commentUpdateState: 'ALL_FAILED_UNKNOWN_REASON' }, { requestedComment: true }).ok).toBe(false);
  });
  it('requires a created suggestion id for a SUGGEST batch', () => {
    expect(interpretBatchResponse({ commentUpdateState: 'ALL_SAVED', suggestionResponses: [{ createdSuggestionIds: [] }] }, { requestedComment: true, requestedSuggestion: true }).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test docs-client`
Expected: FAIL — cannot resolve `../../src/google/docs-client.js`.

- [ ] **Step 3: Implement `docs-client.ts`**

`get` calls `documents.get` with `includeTabsContent: true` and `suggestionsViewMode: 'SUGGESTIONS_INLINE'`. `batchUpdate` posts to `documents.batchUpdate` with the given `writeControl`. `interpretBatchResponse` implements the spec's request-dependent success rule: `NO_UPDATES_REQUESTED` is success for a pure edit; `ALL_SAVED` is required when a comment or suggestion was requested; a SUGGEST batch additionally requires a non-empty `createdSuggestionIds`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test docs-client`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/google/docs-client.ts companion/tests/google/docs-client.test.ts
git commit -m "feat(companion): add the Google Docs client"
```

---

## Task 11: Google document host

**Files:**
- Create: `companion/src/google/host.ts`
- Test: `companion/tests/google/host.test.ts`

**Interfaces:**
- Consumes: `DocumentHost`, `ReadResult`, `ApplyResult`, `Operation`, `Reference` from Task 2; `DocsClient` from Task 10; `buildIndex` from Task 7.
- Produces: `class GoogleDocsHost implements DocumentHost`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { toBatchRequests } from '../../src/google/host.js';

describe('toBatchRequests', () => {
  it('maps a replace to a delete then an insert', () => {
    const requests = toBatchRequests({ kind: 'replace', range: { tabId: 't', structuralPath: [], startIndex: 5, endIndex: 9, quotedText: 'x', prefix: '', suffix: '' }, text: 'y' });
    expect(requests.map((r) => Object.keys(r)[0])).toEqual(['deleteContentRange', 'insertText']);
  });
  it('maps a create-tab to addDocumentTab', () => {
    expect(toBatchRequests({ kind: 'create-tab', title: 'T' }).map((r) => Object.keys(r)[0])).toEqual(['addDocumentTab']);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test google/host`
Expected: FAIL — cannot resolve `../../src/google/host.js`.

- [ ] **Step 3: Implement `host.ts`**

Implement `toBatchRequests` for the full mapping from the spec (insert, delete, replace, format, create-tab, create-named-range). Implement `GoogleDocsHost`: `revision()` reads the current revision; `read(reference)` returns a `ReadResult`; `applyOperation(operation, writeMode, requiredRevisionId)` builds requests, calls `batchUpdate`, and returns an `ApplyResult`, rejecting on a stale revision or a transport error.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test google/host`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/google/host.ts companion/tests/google/host.test.ts
git commit -m "feat(companion): add the Google document host"
```

---

## Task 12: Daemon config and secret

**Files:**
- Create: `companion/src/daemon/config.ts`
- Test: `companion/tests/daemon/config.test.ts`

**Interfaces:**
- Consumes: `MirrorStore` from Task 6.
- Produces: `readDaemonConfig(env: NodeJS.ProcessEnv): { dataDir: string; host: string; port: number; auditMaxBytes: number }` and `ensureSecret(store: MirrorStore): Promise<string>`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { readDaemonConfig } from '../../src/daemon/config.js';

describe('readDaemonConfig', () => {
  it('defaults to loopback and port 43120', () => {
    expect(readDaemonConfig({})).toMatchObject({ host: '127.0.0.1', port: 43120, auditMaxBytes: 10485760 });
  });
  it('honours the port override', () => {
    expect(readDaemonConfig({ LDOCS_COMPANION_PORT: '0' }).port).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test daemon/config`
Expected: FAIL — cannot resolve `../../src/daemon/config.js`.

- [ ] **Step 3: Implement `config.ts`**

`readDaemonConfig` returns host `127.0.0.1`, port from `LDOCS_COMPANION_PORT` or `43120`, `auditMaxBytes` `10485760`, and a data directory from `LDOCS_COMPANION_DATA` or the OS app-data path. `ensureSecret` generates a 32-byte hex secret on first run and persists it in `install.json` with file mode `0600`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test daemon/config`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/daemon/config.ts companion/tests/daemon/config.test.ts
git commit -m "feat(companion): add daemon config and the per-install secret"
```

---

## Task 13: Daemon server, document and agent routes

**Files:**
- Create: `companion/src/daemon/server.ts`, `companion/src/daemon/routes/documents.ts`, `companion/src/daemon/routes/agents.ts`
- Test: `companion/tests/daemon/routes.test.ts`

**Interfaces:**
- Consumes: Tasks 2–12.
- Produces: `buildServer(deps): FastifyInstance` with the delta routes from the spec's HTTP routes table, plus the document pair, manifest, tabs, and refresh routes.

- [ ] **Step 1: Write the failing test**

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/daemon/server.js';
import { makeTestDeps } from '../helpers/deps.js';

let app: Awaited<ReturnType<typeof buildServer>> | undefined;
afterEach(async () => { await app?.close(); });

describe('daemon routes', () => {
  it('rejects a mutating request without the secret', async () => {
    app = await buildServer(await makeTestDeps());
    const res = await app.inject({ method: 'POST', url: '/api/v1/documents/d/tasks', payload: { agentId: 'a', prompt: 'p' } });
    expect(res.statusCode).toBe(401);
  });
  it('lists agents with the secret', async () => {
    app = await buildServer(await makeTestDeps({ secret: 's' }));
    const res = await app.inject({ method: 'GET', url: '/api/v1/agents', headers: { 'x-ldocs-secret': 's' } });
    expect(res.statusCode).toBe(200);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test daemon/routes`
Expected: FAIL — cannot resolve `../../src/daemon/server.js`.

- [ ] **Step 3: Implement the server and routes**

`buildServer` registers `@fastify/vite` to serve the panel, a `Host` and `Origin` check, a secret check on mutating routes, and the routes. `documents.ts` implements pair (`POST /api/v1/documents/open { url }`, which fetches the Doc and writes `manifest.json`), manifest, tabs, and content refresh. `agents.ts` implements list, set mode, pause, and disconnect. Add a `companion/tests/helpers/deps.ts` that builds test dependencies with a fake host and a temp data directory.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test daemon/routes`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/daemon companion/tests/daemon/routes.test.ts companion/tests/helpers/deps.ts
git commit -m "feat(companion): add the daemon server and its routes"
```

---

## Task 14: Thread routes, SSE, and the daemon entry point

**Files:**
- Create: `companion/src/daemon/routes/threads.ts`, `companion/src/daemon/routes/events.ts`, `companion/src/daemon/main.ts`
- Test: `companion/tests/daemon/threads.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 13.
- Produces: private-thread routes (create, reply, resolve, reopen) and `GET /api/v1/events` emitting the `comment`, `task`, `agent`, and `mirror-refresh` event types with the payloads from the spec; `main.ts` builds the server, listens, and writes `install.json`.

- [ ] **Step 1: Write the failing test**

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/daemon/server.js';
import { makeTestDeps } from '../helpers/deps.js';

let app: Awaited<ReturnType<typeof buildServer>> | undefined;
afterEach(async () => { await app?.close(); });

describe('thread routes', () => {
  it('creates, replies to, and resolves a private thread', async () => {
    app = await buildServer(await makeTestDeps({ secret: 's' }));
    const headers = { 'x-ldocs-secret': 's' };
    const created = await app.inject({ method: 'POST', url: '/api/v1/documents/d/threads', headers, payload: { body: 'first' } });
    expect(created.statusCode).toBe(201);
    const { threadId } = created.json();
    expect((await app.inject({ method: 'POST', url: `/api/v1/threads/${threadId}/replies`, headers, payload: { body: 'second' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/api/v1/threads/${threadId}/resolve`, headers })).json().state).toBe('resolved');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test daemon/threads`
Expected: FAIL — 404 for the thread routes.

- [ ] **Step 3: Implement the thread routes, the SSE route, and `main.ts`**

`threads.ts` operates on the store's local thread store only; no Google calls. `events.ts` holds an SSE client list and emits the four event types with the spec's payload fields. `main.ts` reads the config, ensures the secret, builds the server, listens, and writes `install.json`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test daemon/threads`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/daemon companion/tests/daemon/threads.test.ts
git commit -m "feat(companion): add thread routes, SSE, and the daemon entry point"
```

---

## Task 15: MCP shim

**Files:**
- Create: `companion/src/mcp/client.ts`, `companion/src/mcp/server.ts`, `companion/src/mcp/main.ts`
- Test: `companion/tests/mcp/server.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 13, 14; `install.json` from Task 12.
- Produces: the Slice 1 MCP resources and the tools `create_private_comment`, `reply_to_thread`, and `resolve_thread`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { buildMcpServer } from '../../src/mcp/server.js';
import { makeFakeDaemonClient } from '../helpers/fake-daemon.js';

describe('mcp server', () => {
  it('registers only the Slice 1 tools', () => {
    const names = buildMcpServer(makeFakeDaemonClient()).listToolNames();
    expect(names.sort()).toEqual(['create_private_comment', 'reply_to_thread', 'resolve_thread']);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test mcp/server`
Expected: FAIL — cannot resolve `../../src/mcp/server.js`.

- [ ] **Step 3: Implement the shim**

`client.ts` reads `install.json` and makes authenticated loopback calls. `server.ts` registers the Slice 1 resources and the three tools, passing the agent handle from `LDOCS_COMPANION_AGENT`. `main.ts` runs the stdio transport and writes logs to stderr. Add `companion/tests/helpers/fake-daemon.ts`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test mcp/server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add companion/src/mcp companion/tests/mcp companion/tests/helpers/fake-daemon.ts
git commit -m "feat(companion): add the stdio MCP shim"
```

---

## Task 16: Companion panel

**Files:**
- Create: `companion/src/ui/main.tsx`, `companion/src/ui/api.ts`, `companion/src/ui/App.tsx`, `companion/src/ui/components/AgentList.tsx`, `companion/src/ui/components/ModeControl.tsx`
- Test: `companion/tests/ui/api.test.ts`

**Interfaces:**
- Consumes: the daemon routes from Tasks 13–14.
- Produces: `CompanionApi` with the methods from the spec, and the panel components with the props from the spec.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { createApi } from '../../src/ui/api.js';

describe('CompanionApi', () => {
  it('exposes the panel methods', () => {
    const api = createApi({ baseUrl: 'http://127.0.0.1:1', secret: 's' });
    for (const name of ['pair', 'getManifest', 'listAgents', 'setMode', 'listThreads', 'createThread', 'reply', 'resolve', 'subscribe']) {
      expect(typeof (api as unknown as Record<string, unknown>)[name]).toBe('function');
    }
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test ui/api`
Expected: FAIL — cannot resolve `../../src/ui/api.js`.

- [ ] **Step 3: Implement the panel**

`api.ts` implements the method list and the SSE subscription. `App.tsx`, `AgentList.tsx`, and `ModeControl.tsx` use the props from the spec. `main.tsx` mounts `App`. The panel does not render the document.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter ldocs-companion test ui/api && pnpm --filter ldocs-companion build`
Expected: PASS, and the build succeeds.

- [ ] **Step 5: Commit**

```bash
git add companion/src/ui companion/tests/ui/api.test.ts
git commit -m "feat(companion): add the companion panel"
```

---

## Task 17: End-to-end slice gate

**Files:**
- Create: `companion/tests/fixtures/fake-host.ts`, `companion/tests/helpers/runtime.ts`, `companion/tests/e2e/fixtures.ts`, `companion/tests/e2e/companion.spec.ts`
- Test: `companion/tests/e2e/companion.spec.ts`

**Interfaces:**
- Consumes: every earlier task.
- Produces: the Slice 1 gate — pair a fixture Doc, mirror it, read a tab over MCP, create a private comment, and see it in the panel.

- [ ] **Step 1: Write the failing E2E test**

```ts
import { expect, test } from './fixtures.js';

test('pairs a fixture doc and shows a private comment', async ({ page, daemon }) => {
  await daemon.pairFixture();
  await expect(page.getByTestId('document-title')).toHaveText('Fixture Doc');
  await daemon.createPrivateComment('looks good');
  await expect(page.getByTestId('thread-list')).toContainText('looks good');
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter ldocs-companion test:e2e`
Expected: FAIL — the fixtures do not exist.

- [ ] **Step 3: Implement the fixtures and helper**

`fake-host.ts` implements `DocumentHost` by reading `tests/fixtures/google-document.json`. `helpers/runtime.ts` builds and spawns the daemon on an OS-assigned loopback port and waits for readiness. `e2e/fixtures.ts` starts the daemon with `LDOCS_COMPANION_FAKE_HOST=1` and exposes the `pairFixture` and `createPrivateComment` helpers.

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter ldocs-companion test:e2e`
Expected: PASS.

- [ ] **Step 5: Run the full gate and commit**

Run: `pnpm --filter ldocs-companion lint && pnpm --filter ldocs-companion typecheck && pnpm --filter ldocs-companion test && pnpm --filter ldocs-companion test:e2e && pnpm verify`
Expected: all PASS.

```bash
git add companion/tests
git commit -m "test(companion): add the slice 1 end-to-end gate"
```

---

## Self-Review Notes

- **Spec coverage:** Slice 1 in the design covers package config (Task 1), core contracts and policy (Tasks 2–4), mirror bundle and store (Tasks 5–6), conversion and index (Task 7), anchors (Task 8), Google auth, client, and host (Tasks 9–11), daemon config, server, routes, and entry (Tasks 12–14), the MCP shim (Task 15), the panel (Task 16), and the E2E gate (Task 17). The Slice 1 design items for persisted schemas, agent identity, and the delta routes are implemented in Tasks 2, 6, 12, and 13.
- **Deferred by design:** the write path, the task queue, `propose_edit` and `apply_edit`, and the audit view belong to Slices 2 and 3 and are not in this plan.
- **Review Focus tests:** the `NO_UPDATES_REQUESTED` rule is pinned in Task 10; the non-BMP offset in Task 7; the ambiguous anchor in Task 8; the stale-revision rejection contract in Task 11; the empty document in Task 7.
