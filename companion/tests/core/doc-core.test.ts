import { describe, expect, it } from 'vitest';
import {
  chunkByHeadings,
  cleanOffsetToDocIndex,
  extractDocModel,
  parseDocId,
  renderCompactDoc,
  searchDoc,
} from '../../src/core/doc-core.js';

describe('doc-core', () => {
  it('parses Doc IDs from URLs and raw IDs', () => {
    const id = '17Pw2TC7a3CtOyZgdb2jesRZzNiwyMhDhermqCh2Kjwk';
    expect(parseDocId(`https://docs.google.com/document/d/${id}/edit?tab=t.0`)).toBe(id);
    expect(parseDocId(id)).toBe(id);
    expect(() => parseDocId('not-a-doc')).toThrow();
  });

  it('skips pending suggestedDeletionIds and maps UTF-16 boundaries across deletions and emoji', () => {
    const raw = {
      documentId: 'doc12345678901234567890',
      title: 'T',
      revisionId: 'r1',
      tabs: [
        {
          tabProperties: { tabId: 't.0', title: 'Main' },
          documentTab: {
            body: {
              content: [
                {
                  startIndex: 1,
                  endIndex: 25,
                  paragraph: {
                    paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                    elements: [
                      { startIndex: 1, endIndex: 5, textRun: { content: 'a😀 ' } },
                      {
                        startIndex: 5,
                        endIndex: 9,
                        textRun: { content: 'old ', suggestedDeletionIds: ['s1'] },
                      },
                      { startIndex: 9, endIndex: 15, textRun: { content: 'world\n' } },
                    ],
                  },
                },
              ],
            },
            commentAnchors: {
              a1: { ranges: [{ startIndex: 9, endIndex: 14 }] },
            },
          },
        },
      ],
      comments: [
        {
          commentId: 'c1',
          status: 'OPEN',
          plainTextQuote: 'world',
          anchorId: 'a1',
          headPost: {
            postId: 'p1',
            content: '@opencode tighten',
            author: { displayName: 'Ada', me: true },
          },
          replies: [],
        },
      ],
    };

    const model = extractDocModel(raw);
    const p = model.paragraphs[0]!;
    expect(p.text).toBe('a😀 world');
    const worldIdx = p.text.indexOf('world');
    expect(cleanOffsetToDocIndex(p.runs, worldIdx, false)).toBe(9);
    expect(cleanOffsetToDocIndex(p.runs, worldIdx + 5, true)).toBe(14);
    expect(model.openComments[0]?.anchor).toEqual({ tabId: 't.0', startIndex: 9, endIndex: 14 });
    expect(renderCompactDoc(model)).toContain('a😀 world');
  });

  it('handles empty docs and heading-less docs via paragraph-window chunking', () => {
    const empty = extractDocModel({
      documentId: 'd'.repeat(22),
      title: 'Empty',
      revisionId: 'r0',
      tabs: [],
    });
    expect(chunkByHeadings(empty)).toEqual([]);

    const longBody = Array.from({ length: 12 }, (_, i) => ({
      startIndex: i * 100 + 1,
      endIndex: (i + 1) * 100,
      paragraph: {
        paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
        elements: [
          {
            startIndex: i * 100 + 1,
            endIndex: (i + 1) * 100,
            textRun: { content: `P${i} ${'x'.repeat(80)}\n` },
          },
        ],
      },
    }));
    const model = extractDocModel({
      documentId: 'd'.repeat(22),
      title: 'No Headings',
      revisionId: 'r1',
      tabs: [
        {
          tabProperties: { tabId: 't.0', title: 'Main' },
          documentTab: { body: { content: longBody } },
        },
      ],
    });
    const sections = chunkByHeadings(model, 300);
    expect(sections.length).toBeGreaterThan(2);
    expect(searchDoc(model, 'P5')[0]?.pid).toBe('p6');
  });

  it('chunks by Tab and Heading tree across nested tabs and tables', () => {
    const raw = {
      documentId: 'd'.repeat(22),
      title: 'Multi-Tab',
      revisionId: 'r2',
      tabs: [
        {
          tabProperties: { tabId: 't.0', title: 'Overview' },
          documentTab: {
            body: {
              content: [
                {
                  startIndex: 1,
                  endIndex: 10,
                  paragraph: {
                    paragraphStyle: { namedStyleType: 'HEADING_1' },
                    elements: [{ startIndex: 1, endIndex: 10, textRun: { content: 'Goals\n' } }],
                  },
                },
                {
                  startIndex: 10,
                  endIndex: 25,
                  paragraph: {
                    paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                    elements: [
                      { startIndex: 10, endIndex: 25, textRun: { content: 'Ship PR 1 fast\n' } },
                    ],
                  },
                },
              ],
            },
          },
          childTabs: [
            {
              tabProperties: { tabId: 't.1', title: 'Appendix' },
              documentTab: {
                body: {
                  content: [
                    {
                      table: {
                        tableRows: [
                          {
                            tableCells: [
                              {
                                content: [
                                  {
                                    startIndex: 2,
                                    endIndex: 12,
                                    paragraph: {
                                      paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
                                      elements: [
                                        {
                                          startIndex: 2,
                                          endIndex: 12,
                                          textRun: { content: 'Cell text\n' },
                                        },
                                      ],
                                    },
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    };
    const model = extractDocModel(raw);
    const sections = chunkByHeadings(model);
    expect(sections.map((s) => s.tabId)).toEqual(['t.0', 't.1']);
    expect(sections[0]?.heading).toBe('Goals');
    expect(sections[1]?.paragraphs[0]?.inTable).toBe(true);
  });
});
