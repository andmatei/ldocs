import { useId, useRef, useState } from 'react';
import type { AgentHarness, AgentIdentity, AgentMode } from '../../core/types.js';
import type { SaveIdentityPayload } from '../api.js';

interface Props {
  identities: AgentIdentity[];
  onSave: (payload: SaveIdentityPayload) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

const emptyDraft = (): SaveIdentityPayload => ({
  handle: '',
  displayName: '',
  harness: 'opencode',
  command: '',
  mode: 'suggestion',
  tags: [],
  systemPrompt: '',
  commentPrefix: false,
});

export function IdentityManager({ identities, onSave, onDelete }: Props) {
  const formId = useId();
  const [draft, setDraft] = useState<SaveIdentityPayload>(emptyDraft);
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AgentIdentity | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const startEdit = (item: AgentIdentity) => {
    setDraft({
      id: item.id,
      handle: item.handle,
      displayName: item.displayName,
      harness: item.harness,
      command: item.command ?? '',
      mode: item.mode,
      tags: item.tags,
      systemPrompt: item.systemPrompt ?? '',
      commentPrefix: Boolean(item.commentPrefix),
    });
    setTagsText(item.tags.join(', '));
  };

  const resetForm = () => {
    setDraft(emptyDraft());
    setTagsText('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const ok = await onSave({ ...draft, tags });
      if (ok) resetForm();
    } finally {
      setSaving(false);
    }
  };

  const openDeleteConfirm = (item: AgentIdentity) => {
    setPendingDelete(item);
    dialogRef.current?.showModal();
  };

  const handleDialogClose = () => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const choice = dlg.returnValue;
    dlg.returnValue = '';
    if (choice === 'delete' && pendingDelete) {
      void onDelete(pendingDelete.id);
    }
    setPendingDelete(null);
  };

  return (
    <section aria-labelledby="identities-heading" className="card">
      <h2 id="identities-heading">Local Agent Identities ({identities.length})</h2>

      {identities.map((item) => (
        <article key={item.id} className="card">
          <div className="row space-between">
            <strong>
              @{item.handle} · {item.displayName}
            </strong>
            <span className="pill">{item.harness}</span>
          </div>
          <div className="row">
            <span className="pill">{item.mode}</span>
            {item.tags.map((t) => (
              <span key={t} className="pill">
                #{t}
              </span>
            ))}
          </div>
          <div className="row">
            <button type="button" className="secondary" onClick={() => startEdit(item)}>
              Edit
            </button>
            <button type="button" className="danger" onClick={() => openDeleteConfirm(item)}>
              Delete
            </button>
          </div>
        </article>
      ))}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="card"
        aria-labelledby={`${formId}-title`}
      >
        <h2 id={`${formId}-title`}>{draft.id ? `Edit @${draft.handle}` : 'Add Local Identity'}</h2>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${formId}-handle`}>Handle (without @)</label>
            <input
              id={`${formId}-handle`}
              required
              pattern="[A-Za-z0-9._-]+"
              value={draft.handle}
              onChange={(e) => setDraft({ ...draft, handle: e.target.value })}
              placeholder="opencode2"
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-name`}>Display name</label>
            <input
              id={`${formId}-name`}
              required
              value={draft.displayName}
              onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
              placeholder="API Reviewer"
            />
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${formId}-harness`}>Harness</label>
            <select
              id={`${formId}-harness`}
              value={draft.harness}
              onChange={(e) => setDraft({ ...draft, harness: e.target.value as AgentHarness })}
            >
              <option value="opencode">opencode</option>
              <option value="claude">claude</option>
              <option value="codex">codex</option>
              <option value="script">script (custom command)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${formId}-mode`}>Mode</label>
            <select
              id={`${formId}-mode`}
              value={draft.mode}
              onChange={(e) => setDraft({ ...draft, mode: e.target.value as AgentMode })}
            >
              <option value="suggestion">suggestion (comments + SUGGEST edits)</option>
              <option value="reviewer">reviewer (comments only)</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-cmd`}>
            Model / command override (optional, or &quot;echo&quot; for mock)
          </label>
          <input
            id={`${formId}-cmd`}
            value={draft.command ?? ''}
            onChange={(e) => setDraft({ ...draft, command: e.target.value })}
            placeholder="e.g. github-copilot/claude-sonnet-5.6 or echo"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-tags`}>Tags (comma-separated)</label>
          <input
            id={`${formId}-tags`}
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="writing, review, apix"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-sys`}>Persona / lens instructions (optional)</label>
          <textarea
            id={`${formId}-sys`}
            rows={2}
            value={draft.systemPrompt ?? ''}
            onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
            placeholder="Focus on missing rollback plans and unclear ownership."
          />
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={Boolean(draft.commentPrefix)}
            onChange={(e) => setDraft({ ...draft, commentPrefix: e.target.checked })}
          />
          Prefix posted comments with [@handle]
        </label>

        <div className="row">
          <button type="submit" disabled={saving}>
            {draft.id ? 'Save Changes' : 'Add Identity'}
          </button>
          {draft.id && (
            <button type="button" className="secondary" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <dialog ref={dialogRef} aria-labelledby="delete-id-title" onClose={handleDialogClose}>
        <h1 id="delete-id-title">Delete identity?</h1>
        <p className="muted">
          Remove @{pendingDelete?.handle ?? ''} from this machine? Active sessions for it will stop.
        </p>
        <form method="dialog" className="row" style={{ marginTop: 12 }}>
          <button type="submit" value="cancel" className="secondary" autoFocus>
            Cancel
          </button>
          <button type="submit" value="delete" className="danger">
            Delete
          </button>
        </form>
      </dialog>
    </section>
  );
}
