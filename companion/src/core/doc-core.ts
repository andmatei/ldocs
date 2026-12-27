import type {
  CommentPost,
  DocModel,
  DocParagraph,
  DocSection,
  OpenComment,
  TextRunMap,
} from './types.js';

interface RawSuggestedMeta {
  suggestedInsertionIds?: string[];
  suggestedDeletionIds?: string[];
}

interface RawElement {
  startIndex?: number;
  endIndex?: number;
  textRun?: RawSuggestedMeta & { content?: string };
  person?: RawSuggestedMeta & { personProperties?: { name?: string } };
  dateElement?: RawSuggestedMeta & { dateElementProperties?: { displayText?: string } };
  richLink?: RawSuggestedMeta & { richLinkProperties?: { title?: string } };
  inlineObjectElement?: RawSuggestedMeta;
  footnoteReference?: RawSuggestedMeta;
  equation?: RawSuggestedMeta;
  horizontalRule?: RawSuggestedMeta;
  columnBreak?: RawSuggestedMeta;
  pageBreak?: RawSuggestedMeta;
  autoText?: RawSuggestedMeta;
}

interface RawStructuralElement {
  startIndex?: number;
  endIndex?: number;
  paragraph?: {
    elements?: RawElement[];
    paragraphStyle?: { namedStyleType?: string };
  };
  table?: {
    tableRows?: Array<{ tableCells?: Array<{ content?: RawStructuralElement[] }> }>;
  };
}

interface RawTab {
  tabProperties?: { tabId?: string; title?: string };
  documentTab?: {
    body?: { content?: RawStructuralElement[] };
    commentAnchors?: Record<string, { ranges?: Array<{ startIndex?: number; endIndex?: number }> }>;
  };
  childTabs?: RawTab[];
}

interface RawPost {
  postId?: string;
  content?: string;
  createTime?: string;
  author?: { displayName?: string; me?: boolean };
}

interface RawComment {
  commentId?: string;
  status?: string;
  plainTextQuote?: string;
  anchorId?: string;
  headPost?: RawPost;
  replies?: RawPost[];
}

interface RawDoc {
  documentId?: string;
  title?: string;
  revisionId?: string;
  tabs?: RawTab[];
  body?: { content?: RawStructuralElement[] };
  comments?: RawComment[];
}

export function parseDocId(input: string): string {
  const trimmed = String(input ?? '').trim();
  const urlMatch = trimmed.match(/docs\.google\.com\/document\/d\/([\w-]{20,})/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[\w-]{20,}$/.test(trimmed)) return trimmed;
  throw new Error(`Invalid Google Docs URL or document ID: ${trimmed}`);
}

function* walkTabs(tabs: RawTab[] | undefined): Generator<RawTab> {
  for (const tab of tabs ?? []) {
    yield tab;
    if (tab.childTabs?.length) yield* walkTabs(tab.childTabs);
  }
}

function elementText(el: RawElement): string {
  if (el.textRun) return el.textRun.content ?? '';
  if (el.person) return `@${el.person.personProperties?.name ?? 'person'}`;
  if (el.dateElement) return el.dateElement.dateElementProperties?.displayText ?? '[date]';
  if (el.richLink) return `[${el.richLink.richLinkProperties?.title ?? 'link'}]`;
  if (el.inlineObjectElement) return '[image]';
  if (el.footnoteReference) return '[fn]';
  return '';
}

function mapPost(raw: RawPost | undefined): CommentPost {
  return {
    postId: raw?.postId ?? '',
    by: raw?.author?.displayName ?? 'Unknown',
    me: Boolean(raw?.author?.me),
    text: raw?.content ?? '',
    createTime: raw?.createTime ?? '',
  };
}

export function extractDocModel(rawDoc: unknown): DocModel {
  const doc = (rawDoc ?? {}) as RawDoc;
  const paragraphs: DocParagraph[] = [];
  const outline: DocModel['outline'] = [];
  const commentAnchors = new Map<string, { tabId: string; startIndex: number; endIndex: number }>();
  let pCount = 0;

  const collectContent = (
    content: RawStructuralElement[] | undefined,
    tabId: string,
    tabTitle: string,
    inTable: boolean,
  ) => {
    for (const item of content ?? []) {
      if (item.paragraph) {
        let cleanText = '';
        const runs: TextRunMap[] = [];
        let hasSuggestion = false;

        for (const el of item.paragraph.elements ?? []) {
          const meta =
            el.textRun ??
            el.person ??
            el.dateElement ??
            el.richLink ??
            el.inlineObjectElement ??
            el.footnoteReference ??
            el.equation ??
            el.horizontalRule ??
            el.columnBreak ??
            el.pageBreak ??
            el.autoText;
          const isDel = Boolean(meta?.suggestedDeletionIds?.length);
          const isIns = Boolean(meta?.suggestedInsertionIds?.length);
          if (isDel || isIns) hasSuggestion = true;
          const text = elementText(el);
          const docStart = el.startIndex ?? 0;
          const docEnd = el.endIndex ?? docStart + text.length;

          if (isDel || !text) {
            // Preserve zero-length sentinel run so anchors.ts detects deleted/unhandled ranges inside quotes.
            if (docEnd > docStart) {
              runs.push({
                cleanStart: cleanText.length,
                docStart,
                docEnd,
                text: '',
                opaque: !el.textRun || !text,
                hasSuggestion: isDel || isIns,
              });
            }
          } else {
            runs.push({
              cleanStart: cleanText.length,
              docStart,
              docEnd,
              text,
              opaque: !el.textRun,
              hasSuggestion: isIns,
            });
            cleanText += text;
          }
        }

        const trimmed = cleanText.replace(/\n$/, '');
        const namedStyle = item.paragraph.paragraphStyle?.namedStyleType ?? 'NORMAL_TEXT';
        if (trimmed.trim()) {
          pCount += 1;
          const pid = `p${pCount}`;
          paragraphs.push({
            pid,
            tabId,
            tabTitle,
            namedStyle,
            inTable,
            startIndex: item.startIndex ?? 0,
            endIndex: item.endIndex ?? 0,
            text: trimmed,
            runs,
            hasSuggestion,
          });
          if (namedStyle.startsWith('HEADING_') || namedStyle === 'TITLE') {
            outline.push({ pid, tabId, tabTitle, level: namedStyle, text: trimmed.slice(0, 120) });
          }
        }
      } else if (item.table) {
        for (const row of item.table.tableRows ?? []) {
          for (const cell of row.tableCells ?? []) {
            collectContent(cell.content, tabId, tabTitle, true);
          }
        }
      }
    }
  };

  if (doc.tabs && doc.tabs.length > 0) {
    for (const tab of walkTabs(doc.tabs)) {
      const tabId = tab.tabProperties?.tabId ?? 't.0';
      const tabTitle = tab.tabProperties?.title ?? 'Tab';
      collectContent(tab.documentTab?.body?.content, tabId, tabTitle, false);
      for (const [aid, anchor] of Object.entries(tab.documentTab?.commentAnchors ?? {})) {
        const range = anchor.ranges?.[0];
        if (range && range.startIndex !== undefined && range.endIndex !== undefined) {
          commentAnchors.set(aid, {
            tabId,
            startIndex: range.startIndex,
            endIndex: range.endIndex,
          });
        }
      }
    }
  } else if (doc.body?.content) {
    collectContent(doc.body.content, 't.0', 'Main', false);
  }

  const openComments: OpenComment[] = (doc.comments ?? [])
    .filter((c) => c.status === 'OPEN' && c.commentId)
    .map((c) => ({
      commentId: c.commentId!,
      quote: c.plainTextQuote ?? '',
      anchor: c.anchorId ? (commentAnchors.get(c.anchorId) ?? null) : null,
      posts: [mapPost(c.headPost), ...(c.replies ?? []).map(mapPost)],
    }));

  return {
    documentId: doc.documentId ?? '',
    title: doc.title ?? 'Untitled',
    revisionId: doc.revisionId ?? '',
    paragraphs,
    outline,
    openComments,
  };
}

export function cleanOffsetToDocIndex(
  runs: TextRunMap[],
  cleanPos: number,
  isEnd = false,
): number | null {
  for (const run of runs) {
    const end = run.cleanStart + run.text.length;
    const hit = isEnd
      ? cleanPos > run.cleanStart && cleanPos <= end
      : cleanPos >= run.cleanStart && cleanPos < end;
    if (hit) {
      if (run.opaque) return isEnd ? run.docEnd : run.docStart;
      return run.docStart + (cleanPos - run.cleanStart);
    }
  }
  return null;
}

export function chunkByHeadings(model: DocModel, maxSectionChars = 5000): DocSection[] {
  if (model.paragraphs.length === 0) return [];
  const rawGroups: Array<{
    tabId: string;
    tabTitle: string;
    heading: string;
    level: string;
    paragraphs: DocParagraph[];
  }> = [];

  for (const p of model.paragraphs) {
    const isHeading = p.namedStyle.startsWith('HEADING_') || p.namedStyle === 'TITLE';
    const current = rawGroups[rawGroups.length - 1];
    if (!current || current.tabId !== p.tabId || isHeading) {
      rawGroups.push({
        tabId: p.tabId,
        tabTitle: p.tabTitle,
        heading: isHeading ? p.text : p.tabTitle,
        level: isHeading ? p.namedStyle : 'TAB_ROOT',
        paragraphs: [p],
      });
    } else {
      current.paragraphs.push(p);
    }
  }

  const sections: DocSection[] = [];
  let sIdx = 0;

  for (const group of rawGroups) {
    let bucket: DocParagraph[] = [];
    let bucketChars = 0;
    let part = 0;

    const flush = () => {
      if (bucket.length === 0) return;
      sIdx += 1;
      part += 1;
      sections.push({
        sectionId: `s${sIdx}`,
        tabId: group.tabId,
        tabTitle: group.tabTitle,
        heading: part > 1 ? `${group.heading} (part ${part})` : group.heading,
        level: group.level,
        paragraphs: bucket,
        charCount: bucketChars,
      });
      bucket = [];
      bucketChars = 0;
    };

    for (const p of group.paragraphs) {
      if (bucket.length > 0 && bucketChars + p.text.length > maxSectionChars) {
        flush();
      }
      bucket.push(p);
      bucketChars += p.text.length;
    }
    flush();
  }

  return sections;
}

export function searchDoc(
  model: DocModel,
  query: string,
): Array<{ pid: string; tabId: string; sectionId: string; snippet: string }> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const sections = chunkByHeadings(model);
  const pidToSection = new Map<string, string>();
  for (const s of sections) {
    for (const p of s.paragraphs) pidToSection.set(p.pid, s.sectionId);
  }

  const hits: Array<{ pid: string; tabId: string; sectionId: string; snippet: string }> = [];
  for (const p of model.paragraphs) {
    const idx = p.text.toLowerCase().indexOf(q);
    if (idx === -1) continue;
    const lo = Math.max(0, idx - 40);
    const hi = Math.min(p.text.length, idx + q.length + 60);
    hits.push({
      pid: p.pid,
      tabId: p.tabId,
      sectionId: pidToSection.get(p.pid) ?? 's1',
      snippet: p.text.slice(lo, hi),
    });
  }
  return hits;
}

export function renderCompactDoc(model: DocModel, maxChars = 25_000): string {
  const lines = [`# ${model.title}`, ''];
  let total = lines[0]!.length;
  for (const p of model.paragraphs) {
    const prefix = p.namedStyle.startsWith('HEADING_')
      ? `${'#'.repeat(Number(p.namedStyle.slice(8)) || 2)} `
      : '';
    const line = `[${p.pid} | ${p.tabTitle}] ${prefix}${p.text}`;
    if (total + line.length > maxChars) {
      lines.push(
        `\n... (truncated at ${maxChars} chars; ${model.paragraphs.length} paragraphs total)`,
      );
      break;
    }
    lines.push(line);
    total += line.length + 1;
  }
  return lines.join('\n');
}
