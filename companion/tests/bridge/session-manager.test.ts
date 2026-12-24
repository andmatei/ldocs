import { describe, expect, it } from 'vitest';
import { extractDocModel } from '../../src/core/doc-core.js';
import type { AgentIdentity } from '../../src/core/types.js';
import {
  extractJsonObject,
  SessionManager,
  type HarnessRunArgs,
} from '../../src/bridge/session-manager.js';

const identity: AgentIdentity = {
  id: 'id-1',
  handle: 'opencode',
  displayName: 'OpenCode',
  kind: 'local',
  harness: 'opencode',
  mode: 'suggestion',
  tags: ['writing'],
};

const makeModel = (rev: string, lines: string[]) =>
  extractDocModel({
    documentId: '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk',
    title: 'Design Doc',
    revisionId: rev,
    tabs: [
      {
        tabProperties: { tabId: 't.0', title: 'Main' },
        documentTab: {
          body: {
            content: lines.map((line, i) => ({
              startIndex: i * 50 + 1,
              endIndex: i * 50 + 1 + line.length + 1,
              paragraph: {
                paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                elements: [
                  {
                    startIndex: i * 50 + 1,
                    endIndex: i * 50 + 1 + line.length + 1,
                    textRun: { content: `${line}\n` },
                  },
                ],
              },
            })),
          },
        },
      },
    ],
  });

describe('SessionManager', () => {
  it('reuses a warm session within TTL, injects paragraph diffs on small edits, and resets on >30% rewrite or TTL expiry', async () => {
    let now = 1_000_000;
    const calls: HarnessRunArgs[] = [];
    const manager = new SessionManager({
      ttlMs: 600_000,
      now: () => now,
      runner: async (args) => {
        calls.push(args);
        return JSON.stringify({ proposals: [{ kind: 'comment', quote: 'P1', body: 'ok' }] });
      },
    });

    const m1 = makeModel('r1', ['P1 alpha', 'P2 beta', 'P3 gamma', 'P4 delta', 'P5 epsilon']);
    const r1 = await manager.runTurn(m1, identity, 'Review');
    expect(r1.proposals.length).toBe(1);
    const firstSessionId = calls[0]!.sessionId;
    expect(firstSessionId).toBeTruthy();
    expect(calls[0]!.prompt).toContain('P1 alpha');

    // Small edit (1 of 5 paragraphs = 20% <= 30%): reuses session + injects diff only.
    now += 60_000;
    const m2 = makeModel('r2', [
      'P1 alpha',
      'P2 beta edited',
      'P3 gamma',
      'P4 delta',
      'P5 epsilon',
    ]);
    await manager.runTurn(m2, identity, 'Check again');
    expect(calls[1]!.sessionId).toBe(firstSessionId);
    expect(calls[1]!.prompt).toContain('P2 beta edited');
    expect(calls[1]!.prompt).not.toContain('P5 epsilon');

    // Large rewrite (3 of 5 = 60% > 30%): resets to a fresh session ID.
    now += 60_000;
    const m3 = makeModel('r3', ['New 1', 'New 2', 'New 3', 'P4 delta', 'P5 epsilon']);
    await manager.runTurn(m3, identity, 'Check rewrite');
    const resetSessionId = calls[2]!.sessionId;
    expect(resetSessionId).not.toBe(firstSessionId);

    // TTL expiry (> 600_000ms idle): starts another fresh session.
    now += 600_001;
    await manager.runTurn(m3, identity, 'After expiry');
    expect(calls[3]!.sessionId).not.toBe(resetSessionId);
  });

  it('forks per comment thread from the Doc base session and caches thread fork IDs', async () => {
    const calls: HarnessRunArgs[] = [];
    const manager = new SessionManager({
      runner: async (args) => {
        calls.push(args);
        return JSON.stringify({ reply: 'Tightened.', suggestion: null });
      },
    });
    const model = makeModel('r1', ['One paragraph']);

    await manager.runThreadFork(model, identity, 'thread-A', 'Tighten this');
    expect(calls[0]!.fork).toBe(true);
    const baseSessionId = calls[0]!.sessionId;

    await manager.runThreadFork(model, identity, 'thread-A', 'Follow up');
    expect(calls[1]!.fork).toBe(false);
    expect(calls[1]!.sessionId).not.toBe(baseSessionId);

    expect(manager.listSessions(model.documentId)[0]?.forkCount).toBe(1);
    expect(manager.stopSession(model.documentId, identity.id)).toBe(true);
    expect(manager.listSessions(model.documentId)).toEqual([]);
  });

  it('strips ANSI escape sequences and unwraps fenced JSON', () => {
    const ansi = `${String.fromCharCode(27)}[32m> build${String.fromCharCode(27)}[0m\n\`\`\`json\n{"reply":"clean"}\n\`\`\``;
    expect(extractJsonObject(ansi)).toEqual({ reply: 'clean' });
  });
});
