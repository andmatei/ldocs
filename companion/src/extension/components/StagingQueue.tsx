import { useState } from 'react';
import type { StagedProposal } from '../../core/types.js';

interface Props {
  activeDocId: string;
  proposals: StagedProposal[];
  onUpdate: (
    id: string,
    patch: { kind?: 'comment' | 'suggestion'; quote?: string; body?: string; replace?: string },
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onPost: (id: string) => Promise<void>;
}

interface ProposalCardProps {
  activeDocId: string;
  item: StagedProposal;
  onUpdate: Props['onUpdate'];
  onDelete: Props['onDelete'];
  onPost: Props['onPost'];
}

function ProposalCard({ activeDocId, item, onUpdate, onDelete, onPost }: ProposalCardProps) {
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [draftReplace, setDraftReplace] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  const body = draftBody ?? item.body;
  const replace = draftReplace ?? item.replace ?? '';

  const locked =
    item.status === 'posted' || item.status === 'posting' || item.status === 'needs_verification';
  const statusTone =
    item.status === 'posted'
      ? 'ok'
      : item.status === 'needs_verification' || item.status === 'failed'
        ? 'danger'
        : item.anchorStatus === 'ambiguous' ||
            item.anchorStatus === 'orphaned' ||
            item.overlapsOpaque
          ? 'warn'
          : '';

  const flushPendingEdits = async () => {
    if (locked) return;
    const patch: { body?: string; replace?: string } = {};
    if (draftBody !== null && draftBody !== item.body) patch.body = draftBody;
    if (
      item.kind === 'suggestion' &&
      draftReplace !== null &&
      draftReplace !== (item.replace ?? '')
    ) {
      patch.replace = draftReplace;
    }
    if (Object.keys(patch).length > 0) {
      await onUpdate(item.id, patch);
    }
    setDraftBody(null);
    setDraftReplace(null);
  };

  const handlePost = async (downgradeToComment = false) => {
    if (item.documentId !== activeDocId) return;
    setPosting(true);
    try {
      await flushPendingEdits();
      if (downgradeToComment && item.kind === 'suggestion') {
        await onUpdate(item.id, { kind: 'comment' });
      }
      await onPost(item.id);
    } finally {
      setPosting(false);
    }
  };

  return (
    <article className="card">
      <div className="row space-between">
        <div className="row">
          <span className="pill">@{item.handle}</span>
          <span className="pill">{item.kind}</span>
        </div>
        <span className={`pill ${statusTone}`}>
          {item.status === 'staged' && item.anchorStatus
            ? `${item.status} · ${item.anchorStatus}`
            : item.status}
        </span>
      </div>

      <blockquote className="quote">{item.quote}</blockquote>

      {item.error && <p className="status error">{item.error}</p>}

      {item.kind === 'suggestion' && (
        <div className="field">
          <label htmlFor={`repl-${item.id}`}>Suggested replacement</label>
          <textarea
            id={`repl-${item.id}`}
            rows={2}
            value={replace}
            disabled={locked || posting}
            onChange={(e) => setDraftReplace(e.target.value)}
            onBlur={() => void flushPendingEdits()}
          />
        </div>
      )}

      <div className="field">
        <label htmlFor={`body-${item.id}`}>
          {item.kind === 'suggestion' ? 'Rationale (private note)' : 'Comment to post'}
        </label>
        <textarea
          id={`body-${item.id}`}
          rows={2}
          value={body}
          disabled={locked || posting}
          onChange={(e) => setDraftBody(e.target.value)}
          onBlur={() => void flushPendingEdits()}
        />
      </div>

      <div className="row">
        {item.status !== 'posted' && item.status !== 'needs_verification' && (
          <>
            {!(item.kind === 'suggestion' && item.overlapsOpaque) && (
              <button
                type="button"
                disabled={posting || item.documentId !== activeDocId}
                onClick={() => void handlePost(false)}
              >
                {posting
                  ? 'Posting…'
                  : item.kind === 'suggestion'
                    ? 'Post Suggestion'
                    : 'Post Comment'}
              </button>
            )}
            {item.kind === 'suggestion' && item.overlapsOpaque && (
              <button
                type="button"
                disabled={posting || item.documentId !== activeDocId}
                onClick={() => void handlePost(true)}
              >
                {posting ? 'Posting…' : 'Post as Comment'}
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="danger"
          disabled={posting}
          onClick={() => void onDelete(item.id)}
        >
          Drop
        </button>
      </div>
    </article>
  );
}

export function StagingQueue({ activeDocId, proposals, onUpdate, onDelete, onPost }: Props) {
  return (
    <section aria-labelledby="staging-heading" className="card">
      <h2 id="staging-heading">Staged Proposals ({proposals.length})</h2>
      {proposals.length === 0 && <p className="muted">No staged items for this Doc yet.</p>}

      {proposals.map((item) => (
        <ProposalCard
          key={item.id}
          activeDocId={activeDocId}
          item={item}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onPost={onPost}
        />
      ))}
    </section>
  );
}
