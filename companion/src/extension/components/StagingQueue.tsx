import { useState } from 'react';
import type { StagedProposal } from '../../core/types.js';

interface Props {
  activeDocId: string;
  proposals: StagedProposal[];
  onUpdate: (
    id: string,
    patch: { quote?: string; body?: string; replace?: string },
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onPost: (id: string) => Promise<void>;
}

export function StagingQueue({ activeDocId, proposals, onUpdate, onDelete, onPost }: Props) {
  const [postingId, setPostingId] = useState<string | null>(null);

  const handlePost = async (item: StagedProposal) => {
    if (item.documentId !== activeDocId) return;
    setPostingId(item.id);
    try {
      await onPost(item.id);
    } finally {
      setPostingId(null);
    }
  };

  return (
    <section aria-labelledby="staging-heading" className="card">
      <h2 id="staging-heading">Staged Proposals ({proposals.length})</h2>
      {proposals.length === 0 && <p className="muted">No staged items for this Doc yet.</p>}

      {proposals.map((item) => {
        const locked =
          item.status === 'posted' ||
          item.status === 'posting' ||
          item.status === 'needs_verification';
        const statusTone =
          item.status === 'posted'
            ? 'ok'
            : item.status === 'needs_verification' || item.status === 'failed'
              ? 'danger'
              : item.anchorStatus === 'ambiguous' || item.anchorStatus === 'orphaned'
                ? 'warn'
                : '';

        return (
          <article key={item.id} className="card">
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
                  defaultValue={item.replace ?? ''}
                  disabled={locked}
                  onBlur={(e) => {
                    if (e.target.value !== (item.replace ?? '')) {
                      void onUpdate(item.id, { replace: e.target.value });
                    }
                  }}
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
                defaultValue={item.body}
                disabled={locked}
                onBlur={(e) => {
                  if (e.target.value !== item.body) {
                    void onUpdate(item.id, { body: e.target.value });
                  }
                }}
              />
            </div>

            <div className="row">
              {item.status !== 'posted' && item.status !== 'needs_verification' && (
                <button
                  type="button"
                  disabled={postingId === item.id || item.documentId !== activeDocId}
                  onClick={() => void handlePost(item)}
                >
                  {postingId === item.id
                    ? 'Posting…'
                    : item.kind === 'suggestion'
                      ? 'Post Suggestion'
                      : 'Post Comment'}
                </button>
              )}
              <button type="button" className="danger" onClick={() => void onDelete(item.id)}>
                Drop
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
