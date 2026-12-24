import { describe, expect, it } from 'vitest';
import { extractDocModel } from '../../src/core/doc-core.js';
import { reanchorQuote } from '../../src/core/anchors.js';
import {
  compileCommentRequest,
  compileReplyRequest,
  compileSuggestionRequests,
  compileUpdatePostRequest,
} from '../../src/core/diff.js';
import { checkIdentityMode } from '../../src/core/policy.js';

const makeDoc = (paragraphs: Array<{ start: number; elements: unknown[] }>) =>
  extractDocModel({
    documentId: 'd'.repeat(22),
    title: 'Anchor Test',
    revisionId: 'r1',
    tabs: [
      {
        tabProperties: { tabId: 't.0', title: 'Main' },
        documentTab: {
          body: {
            content: paragraphs.map((p) => ({
              startIndex: p.start,
              endIndex: p.start + 50,
              paragraph: {
                paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                elements: p.elements,
              },
            })),
          },
        },
      },
    ],
  });

describe('reanchorQuote', () => {
  it('disambiguates duplicate quotes using 32-char whitespace-normalized context and marks ties ambiguous', () => {
    const model = makeDoc([
      {
        start: 1,
        elements: [
          {
            startIndex: 1,
            endIndex: 35,
            textRun: { content: 'Alpha deploys the service safely.\n' },
          },
        ],
      },
      {
        start: 40,
        elements: [
          {
            startIndex: 40,
            endIndex: 74,
            textRun: { content: 'Beta restarts the service hourly.\n' },
          },
        ],
      },
    ]);

    const ambiguous = reanchorQuote(model, { quote: 'the service' });
    expect(ambiguous.status).toBe('ambiguous');
    expect(ambiguous.candidateCount).toBe(2);

    const remapped = reanchorQuote(model, {
      quote: 'the service',
      contextBefore: 'Beta   restarts',
      contextAfter: 'hourly.',
    });
    expect(remapped.status).toBe('remapped');
    expect(remapped.startIndex).toBe(54);
    expect(remapped.endIndex).toBe(65);
    expect(remapped.pid).toBe('p2');

    const orphaned = reanchorQuote(model, { quote: 'missing phrase' });
    expect(orphaned.status).toBe('orphaned');
    expect(orphaned.candidateCount).toBe(0);
  });

  it('flags opaque smart chips and open suggestions as overlapsOpaque', () => {
    const model = makeDoc([
      {
        start: 1,
        elements: [
          { startIndex: 1, endIndex: 7, textRun: { content: 'Owner ' } },
          { startIndex: 7, endIndex: 8, person: { personProperties: { name: 'Ada' } } },
          { startIndex: 8, endIndex: 16, textRun: { content: ' reviews\n' } },
        ],
      },
      {
        start: 20,
        elements: [
          {
            startIndex: 20,
            endIndex: 27,
            textRun: { content: 'Pending', suggestedInsertionIds: ['s9'] },
          },
          { startIndex: 27, endIndex: 33, textRun: { content: ' text\n' } },
        ],
      },
    ]);

    const chipHit = reanchorQuote(model, { quote: 'Owner @Ada reviews' });
    expect(chipHit.status).toBe('exact');
    expect(chipHit.overlapsOpaque).toBe(true);

    const suggHit = reanchorQuote(model, { quote: 'Pending text' });
    expect(suggHit.status).toBe('exact');
    expect(suggHit.overlapsOpaque).toBe(true);
  });

  it('C1: flags quotes spanning a skipped suggestedDeletionIds run or unhandled element as overlapsOpaque', () => {
    const model = makeDoc([
      {
        start: 1,
        elements: [
          { startIndex: 1, endIndex: 5, textRun: { content: 'foo ' } },
          {
            startIndex: 5,
            endIndex: 9,
            textRun: { content: 'old ', suggestedDeletionIds: ['s1'] },
          },
          { startIndex: 9, endIndex: 13, textRun: { content: 'bar\n' } },
        ],
      },
    ]);
    const res = reanchorQuote(model, { quote: 'foo bar' });
    expect(res.status).toBe('exact');
    expect(res.overlapsOpaque).toBe(true);
  });

  it('I2 & I4: returns matchedText + context and handles repeated whitespace near 32-char boundary', () => {
    const model = makeDoc([
      {
        start: 1,
        elements: [
          {
            startIndex: 1,
            endIndex: 70,
            textRun: {
              content: 'Alpha     extra     spaces before the service in first paragraph.\n',
            },
          },
        ],
      },
      {
        start: 80,
        elements: [
          {
            startIndex: 80,
            endIndex: 140,
            textRun: {
              content: 'Beta      extra     spaces before the service in second paragraph.\n',
            },
          },
        ],
      },
    ]);
    const remapped = reanchorQuote(model, {
      quote: '  the service  ',
      contextBefore: 'Beta extra spaces before',
      contextAfter: 'in second',
    });
    expect(remapped.status).toBe('remapped');
    expect(remapped.matchedText).toBe('the service');
    expect(remapped.contextAfter).toContain('in second');
  });
});

describe('diff compiler', () => {
  it('trims unchanged prefix/suffix words for minimal SUGGEST requests', () => {
    const reqs = compileSuggestionRequests({
      tabId: 't.0',
      startIndex: 100,
      endIndex: 125,
      oldText: 'The quick brown fox jumps',
      newText: 'The quick red fox jumps',
    });
    expect(reqs).toEqual([
      { deleteContentRange: { range: { startIndex: 110, endIndex: 115, tabId: 't.0' } } },
      { insertText: { location: { index: 110, tabId: 't.0' }, text: 'red' } },
    ]);

    expect(() =>
      compileSuggestionRequests({
        tabId: 't.0',
        startIndex: 10,
        endIndex: 15,
        oldText: 'same',
        newText: 'same',
      }),
    ).toThrow();
  });

  it('C1: rejects SUGGEST ranges whose UTF-16 span does not equal oldText length', () => {
    expect(() =>
      compileSuggestionRequests({
        tabId: 't.0',
        startIndex: 1,
        endIndex: 12,
        oldText: 'foo bar',
        newText: 'foo baz',
      }),
    ).toThrow(/length|span/i);
  });

  it('builds comment, reply, and updatePost requests', () => {
    expect(
      compileCommentRequest({ tabId: 't.0', startIndex: 1, endIndex: 5, content: 'hi' }),
    ).toEqual({
      insertComment: { content: 'hi', range: { startIndex: 1, endIndex: 5, tabId: 't.0' } },
    });
    expect(compileReplyRequest({ commentId: 'c1', content: 'ok', resolve: true })).toEqual({
      addCommentReply: { commentId: 'c1', post: { content: 'ok', commentAction: 'RESOLVE' } },
    });
    expect(compileUpdatePostRequest({ commentId: 'c1', postId: 'p1', content: 'done' })).toEqual({
      updateCommentPost: { commentId: 'c1', postId: 'p1', content: 'done' },
    });
  });
});

describe('policy', () => {
  it('refuses suggestion proposals for reviewer mode and allows them in suggestion mode', () => {
    expect(checkIdentityMode('reviewer', 'comment')).toEqual({ allowed: true });
    expect(checkIdentityMode('reviewer', 'suggestion').allowed).toBe(false);
    expect(checkIdentityMode('suggestion', 'suggestion')).toEqual({ allowed: true });
  });
});
