export function compileSuggestionRequests(input: {
  tabId: string;
  startIndex: number;
  endIndex: number;
  oldText: string;
  newText: string;
}): Array<Record<string, unknown>> {
  const { tabId, startIndex, endIndex, oldText, newText } = input;
  if (startIndex >= endIndex) {
    throw new Error('Invalid suggestion range: startIndex must be < endIndex');
  }
  if (endIndex - startIndex !== oldText.length) {
    throw new Error(
      `Suggestion range span (${endIndex - startIndex}) does not match oldText UTF-16 length (${oldText.length})`,
    );
  }
  if (oldText === newText) {
    throw new Error('Replacement makes no change');
  }
  if (newText.includes('\n')) {
    throw new Error('Single-paragraph SUGGEST replacement cannot contain newlines');
  }

  const tok = (s: string) => s.match(/\s+|\S+/g) ?? [];
  const a = tok(oldText);
  const b = tok(newText);

  let pref = 0;
  while (pref < a.length && pref < b.length && a[pref] === b[pref]) pref += 1;

  let suff = 0;
  while (
    suff < a.length - pref &&
    suff < b.length - pref &&
    a[a.length - 1 - suff] === b[b.length - 1 - suff]
  ) {
    suff += 1;
  }

  const prefixLen = a.slice(0, pref).join('').length;
  const delText = a.slice(pref, a.length - suff).join('');
  const insText = b.slice(pref, b.length - suff).join('');

  const d0 = startIndex + prefixLen;
  const d1 = d0 + delText.length;

  if (d1 > endIndex) {
    throw new Error('Computed suggestion span exceeds anchored range');
  }

  const requests: Array<Record<string, unknown>> = [];
  if (d1 > d0) {
    requests.push({
      deleteContentRange: { range: { startIndex: d0, endIndex: d1, tabId } },
    });
  }
  if (insText.length > 0) {
    requests.push({
      insertText: { location: { index: d0, tabId }, text: insText },
    });
  }
  if (requests.length === 0) {
    throw new Error('Replacement makes no change');
  }
  return requests;
}

export function compileCommentRequest(input: {
  tabId: string;
  startIndex: number;
  endIndex: number;
  content: string;
}): Record<string, unknown> {
  if (!input.content.trim()) throw new Error('Comment content must be non-empty');
  if (input.startIndex >= input.endIndex)
    throw new Error('Comment range startIndex must be < endIndex');
  return {
    insertComment: {
      content: input.content,
      range: { startIndex: input.startIndex, endIndex: input.endIndex, tabId: input.tabId },
    },
  };
}

export function compileReplyRequest(input: {
  commentId: string;
  content?: string | undefined;
  resolve?: boolean | undefined;
}): Record<string, unknown> {
  const post: Record<string, unknown> = {};
  if (input.content) post['content'] = input.content;
  if (input.resolve) post['commentAction'] = 'RESOLVE';
  return {
    addCommentReply: {
      commentId: input.commentId,
      post,
    },
  };
}

export function compileUpdatePostRequest(input: {
  commentId: string;
  postId: string;
  content: string;
}): Record<string, unknown> {
  return {
    updateCommentPost: {
      commentId: input.commentId,
      postId: input.postId,
      content: input.content,
    },
  };
}
