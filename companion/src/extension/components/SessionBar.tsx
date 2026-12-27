import { useState } from 'react';
import type { AgentIdentity, SessionSummary } from '../../core/types.js';

interface Props {
  docId: string;
  selectedIdentity: AgentIdentity | undefined;
  sessions: SessionSummary[];
  watcherEnabled: boolean;
  onCreateSession: () => Promise<void>;
  onStopSession: (agentId: string) => Promise<void>;
  onToggleWatcher: (enabled: boolean) => Promise<void>;
}

const MCP_SNIPPET = JSON.stringify(
  {
    mcp: {
      'ldocs-companion': {
        type: 'local',
        command: ['pnpm', '--filter', 'ldocs-companion', 'mcp'],
      },
    },
  },
  null,
  2,
);

export function SessionBar({
  docId,
  selectedIdentity,
  sessions,
  watcherEnabled,
  onCreateSession,
  onStopSession,
  onToggleWatcher,
}: Props) {
  const [showMcp, setShowMcp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    setBusy(true);
    try {
      await onCreateSession();
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="sessions-heading" className="card">
      <div className="row space-between">
        <h2 id="sessions-heading">Sessions ({sessions.length})</h2>
        <button
          type="button"
          className="secondary"
          aria-pressed={watcherEnabled}
          disabled={!docId}
          onClick={() => void onToggleWatcher(!watcherEnabled)}
        >
          @handle Watcher: {watcherEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="row">
        <button
          type="button"
          disabled={!docId || !selectedIdentity || busy}
          onClick={() => void handleCreate()}
        >
          {busy ? 'Starting…' : `Create Session (@${selectedIdentity?.handle ?? 'agent'})`}
        </button>
        <button
          type="button"
          className="secondary"
          aria-expanded={showMcp}
          onClick={() => setShowMcp((v) => !v)}
        >
          Attach Existing via MCP
        </button>
      </div>

      {showMcp && (
        <div className="field">
          <p className="muted">
            Add to ~/.config/opencode/opencode.json to connect any running OpenCode session:
          </p>
          <pre className="snippet">{MCP_SNIPPET}</pre>
          <div className="row">
            <button type="button" className="secondary" onClick={() => void handleCopy()}>
              {copied ? 'Copied' : 'Copy MCP Config'}
            </button>
          </div>
        </div>
      )}

      {sessions.map((s) => (
        <div key={`${s.documentId}:${s.agentId}:${s.scope}`} className="row space-between">
          <span className="muted">
            @{s.handle} ({s.harness}) · {s.forkCount} fork(s) · warm until{' '}
            {new Date(s.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button type="button" className="danger" onClick={() => void onStopSession(s.agentId)}>
            Stop
          </button>
        </div>
      ))}
    </section>
  );
}
