import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CompanionStore } from '../../src/bridge/store.js';

describe('CompanionStore', () => {
  it('generates a 64-char hex secret once with mode 0600 and reuses it on reopen', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-store-'));
    const store = await CompanionStore.open(dir);
    const first = await store.ensureInstall(43120);
    expect(first.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(first.port).toBe(43120);

    const fileStat = await stat(join(dir, 'install.json'));
    expect(fileStat.mode & 0o777).toBe(0o600);

    const reopened = await CompanionStore.open(dir);
    const second = await reopened.ensureInstall(43121);
    expect(second.secret).toBe(first.secret);
    expect(second.port).toBe(43121);
  });

  it('seeds a default @opencode identity and enforces unique case-insensitive handles', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-store-'));
    const store = await CompanionStore.open(dir);
    const seeded = await store.listIdentities();
    expect(seeded.some((i) => i.handle === 'opencode')).toBe(true);

    const added = await store.upsertIdentity({
      handle: 'Reviewer1',
      displayName: 'API Reviewer',
      harness: 'opencode',
      mode: 'reviewer',
      tags: ['apix'],
    });
    expect(added.handle).toBe('Reviewer1');

    await expect(
      store.upsertIdentity({
        handle: 'reviewer1',
        displayName: 'Duplicate',
        harness: 'claude',
        mode: 'suggestion',
        tags: [],
      }),
    ).rejects.toThrow(/already exists/i);

    await store.deleteIdentity(added.id);
    expect((await store.listIdentities()).some((i) => i.id === added.id)).toBe(false);
  });

  it('round-trips staged proposals atomically and tracks open Docs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-store-'));
    const store = await CompanionStore.open(dir);
    const docId = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';

    const created = await store.addProposal(docId, {
      documentId: docId,
      sourceRevisionId: 'r1',
      agentId: 'a1',
      handle: 'opencode',
      kind: 'suggestion',
      quote: 'old text',
      body: 'tighten',
      replace: 'new text',
    });
    expect(created.status).toBe('staged');

    await store.updateProposal(docId, created.id, {
      status: 'needs_verification',
      error: 'ALL_FAILED_UNKNOWN_REASON',
    });

    const reopened = await CompanionStore.open(dir);
    const loaded = await reopened.listProposals(docId);
    expect(loaded[0]?.status).toBe('needs_verification');
    expect(loaded[0]?.error).toBe('ALL_FAILED_UNKNOWN_REASON');

    await reopened.setOpenDoc({
      documentId: docId,
      url: `https://docs.google.com/document/d/${docId}/edit`,
      title: 'Playground',
      revisionId: 'r1',
      updatedAt: new Date().toISOString(),
    });
    expect((await reopened.listOpenDocs())[0]?.title).toBe('Playground');
  });

  it('C4 & I6: serializes concurrent addProposal writes without loss and looks up identities by handle', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ldocs-store-'));
    const store = await CompanionStore.open(dir);
    const docId = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        store.addProposal(docId, {
          documentId: docId,
          sourceRevisionId: 'r1',
          agentId: 'a1',
          handle: 'opencode',
          kind: 'comment',
          quote: `q${idx}`,
          body: `b${idx}`,
        }),
      ),
    );
    expect((await store.listProposals(docId)).length).toBe(10);

    const byHandle = await store.findIdentityByIdOrHandle('OPENCODE');
    expect(byHandle?.id).toBe('default-opencode');
  });
});
