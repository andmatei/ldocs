import { cleanOffsetToDocIndex } from './doc-core.js';
import type { AnchorResolution, DocModel } from './types.js';

const CONTEXT_WINDOW = 32;

function normWs(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

interface Candidate {
  tabId: string;
  startIndex: number;
  endIndex: number;
  pid: string;
  before: string;
  after: string;
  overlapsOpaque: boolean;
}

export function reanchorQuote(
  model: DocModel,
  input: {
    quote: string;
    tabId?: string | undefined;
    contextBefore?: string | undefined;
    contextAfter?: string | undefined;
  },
): AnchorResolution {
  const quote = input.quote.trim();
  if (!quote) {
    return { status: 'orphaned', candidateCount: 0, overlapsOpaque: false };
  }

  const candidates: Candidate[] = [];
  for (const p of model.paragraphs) {
    if (input.tabId && p.tabId !== input.tabId) continue;
    let from = 0;
    while (true) {
      const idx = p.text.indexOf(quote, from);
      if (idx === -1) break;
      const startIndex = cleanOffsetToDocIndex(p.runs, idx, false);
      const endIndex = cleanOffsetToDocIndex(p.runs, idx + quote.length, true);
      if (startIndex !== null && endIndex !== null && startIndex < endIndex) {
        const spanMismatch = endIndex - startIndex !== quote.length;
        const overlapsRun = p.runs.some(
          (r) => (r.opaque || r.hasSuggestion) && r.docStart < endIndex && r.docEnd > startIndex,
        );
        // Normalize whitespace BEFORE slicing to CONTEXT_WINDOW so repeated spaces never truncate context.
        const before = normWs(p.text.slice(0, idx)).slice(-CONTEXT_WINDOW);
        const after = normWs(p.text.slice(idx + quote.length)).slice(0, CONTEXT_WINDOW);
        candidates.push({
          tabId: p.tabId,
          startIndex,
          endIndex,
          pid: p.pid,
          before,
          after,
          overlapsOpaque: spanMismatch || overlapsRun,
        });
      }
      from = idx + 1;
    }
  }

  if (candidates.length === 0) {
    return { status: 'orphaned', candidateCount: 0, overlapsOpaque: false };
  }

  const buildHit = (status: 'exact' | 'remapped', c: Candidate): AnchorResolution => ({
    status,
    candidateCount: 1,
    tabId: c.tabId,
    startIndex: c.startIndex,
    endIndex: c.endIndex,
    pid: c.pid,
    matchedText: quote,
    contextBefore: c.before,
    contextAfter: c.after,
    overlapsOpaque: c.overlapsOpaque,
  });

  if (candidates.length === 1) {
    return buildHit('exact', candidates[0]!);
  }

  const wantBefore = input.contextBefore ? normWs(input.contextBefore).slice(-CONTEXT_WINDOW) : '';
  const wantAfter = input.contextAfter ? normWs(input.contextAfter).slice(0, CONTEXT_WINDOW) : '';

  if (wantBefore || wantAfter) {
    const matched = candidates.filter((c) => {
      const beforeOk =
        !wantBefore ||
        c.before.endsWith(wantBefore) ||
        (c.before.length > 0 && wantBefore.endsWith(c.before));
      const afterOk =
        !wantAfter ||
        c.after.startsWith(wantAfter) ||
        (c.after.length > 0 && wantAfter.startsWith(c.after));
      return beforeOk && afterOk;
    });
    if (matched.length === 1) {
      return buildHit('remapped', matched[0]!);
    }
  }

  return { status: 'ambiguous', candidateCount: candidates.length, overlapsOpaque: false };
}
