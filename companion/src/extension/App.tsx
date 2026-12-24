import { useCallback, useEffect, useMemo, useState } from 'react';
import { parseDocId } from '../core/doc-core.js';
import type { AgentIdentity, SessionSummary, StagedProposal } from '../core/types.js';
import { createBridgeApi, type OpenedDocInfo, type SaveIdentityPayload } from './api.js';
import { IdentityManager } from './components/IdentityManager.js';
import { SessionBar } from './components/SessionBar.js';
import { StagingQueue } from './components/StagingQueue.js';

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:43120';

function tryParseDocId(url: string): string {
  try {
    return parseDocId(url);
  } catch {
    return '';
  }
}

export function App() {
  const [bridgeUrl, setBridgeUrl] = useState(DEFAULT_BRIDGE_URL);
  const [token, setToken] = useState('');
  const [paired, setPaired] = useState(false);
  const [tab, setTab] = useState<'work' | 'identities'>('work');

  const [activeUrl, setActiveUrl] = useState('');
  const [docInfo, setDocInfo] = useState<OpenedDocInfo | null>(null);
  const [identities, setIdentities] = useState<AgentIdentity[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [proposals, setProposals] = useState<StagedProposal[]>([]);
  const [watcherEnabled, setWatcherEnabled] = useState(false);

  const [prompt, setPrompt] = useState(
    'Review this document for clarity, gaps, and propose tight wording suggestions.',
  );
  const [pinnedContext, setPinnedContext] = useState('');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone: '' | 'ok' | 'error' }>({
    text: '',
    tone: '',
  });

  const activeDocId = useMemo(() => tryParseDocId(activeUrl), [activeUrl]);
  const api = useMemo(
    () => (paired && token ? createBridgeApi({ baseUrl: bridgeUrl, token }) : null),
    [bridgeUrl, paired, token],
  );
  const selectedIdentity = identities.find((i) => i.id === selectedAgentId) ?? identities[0];

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    void chrome.storage.local.get(['bridgeUrl', 'pairingToken']).then((stored) => {
      if (typeof stored['bridgeUrl'] === 'string' && stored['bridgeUrl']) {
        setBridgeUrl(stored['bridgeUrl']);
      }
      if (typeof stored['pairingToken'] === 'string' && stored['pairingToken']) {
        setToken(stored['pairingToken']);
        setPaired(true);
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => {
        if (!cancelled) setActiveUrl(active?.url ?? '');
      });
    }
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
      return () => {
        cancelled = true;
      };
    }
    const listener = (msg: { type?: string; url?: string }) => {
      if (msg?.type === 'ACTIVE_TAB') setActiveUrl(msg.url ?? '');
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => {
      cancelled = true;
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, []);

  const refreshDocState = useCallback(async () => {
    if (!api) return;
    try {
      const ids = await api.listIdentities();
      setIdentities(ids);
      setSelectedAgentId((prev) => (ids.some((i) => i.id === prev) ? prev : (ids[0]?.id ?? '')));
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
      return;
    }

    if (!activeDocId) {
      setDocInfo(null);
      setSessions([]);
      setProposals([]);
      setWatcherEnabled(false);
      return;
    }

    try {
      const [info, sess, props] = await Promise.all([
        api.openDoc(activeUrl),
        api.listSessions(activeDocId),
        api.listProposals(activeDocId),
      ]);
      setDocInfo(info);
      setSessions(sess);
      setProposals(props);
      setWatcherEnabled(info.watcherEnabled);
      setStatus({ text: '', tone: '' });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
    }
  }, [api, activeDocId, activeUrl]);

  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    void (async () => {
      try {
        const ids = await api.listIdentities();
        if (cancelled) return;
        setIdentities(ids);
        setSelectedAgentId((prev) => (ids.some((i) => i.id === prev) ? prev : (ids[0]?.id ?? '')));
      } catch (err) {
        if (!cancelled)
          setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
        return;
      }

      if (!activeDocId) {
        if (!cancelled) {
          setDocInfo(null);
          setSessions([]);
          setProposals([]);
          setWatcherEnabled(false);
        }
        return;
      }

      try {
        const [info, sess, props] = await Promise.all([
          api.openDoc(activeUrl),
          api.listSessions(activeDocId),
          api.listProposals(activeDocId),
        ]);
        if (cancelled) return;
        setDocInfo(info);
        setSessions(sess);
        setProposals(props);
        setWatcherEnabled(info.watcherEnabled);
        setStatus({ text: '', tone: '' });
      } catch (err) {
        if (!cancelled)
          setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, activeDocId, activeUrl]);

  useEffect(() => {
    if (!api) return;
    return api.subscribe((ev) => {
      const data = ev.data as Record<string, unknown>;
      if (ev.type === 'identities' && Array.isArray(data['identities'])) {
        setIdentities(data['identities'] as AgentIdentity[]);
      } else if (
        ev.type === 'proposals' &&
        data['docId'] === activeDocId &&
        Array.isArray(data['proposals'])
      ) {
        setProposals(data['proposals'] as StagedProposal[]);
      } else if (
        ev.type === 'sessions' &&
        data['docId'] === activeDocId &&
        Array.isArray(data['sessions'])
      ) {
        setSessions(data['sessions'] as SessionSummary[]);
      } else if (ev.type === 'watcher' && data['docId'] === activeDocId) {
        setWatcherEnabled(Boolean(data['enabled']));
      }
    });
  }, [api, activeDocId]);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = token.trim();
    if (!cleaned) return;
    const candidate = createBridgeApi({ baseUrl: bridgeUrl, token: cleaned });
    try {
      await candidate.listIdentities();
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ bridgeUrl, pairingToken: cleaned });
      }
      setToken(cleaned);
      setPaired(true);
      setStatus({ text: 'Connected to local bridge.', tone: 'ok' });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!api || !activeDocId || !selectedIdentity) return;
    setRunning(true);
    setStatus({ text: `Running @${selectedIdentity.handle}…`, tone: '' });
    try {
      const out = await api.runAgent(
        activeUrl,
        selectedIdentity.id,
        prompt.trim(),
        pinnedContext.trim() || undefined,
      );
      setStatus({ text: `Staged ${out.proposals.length} proposal(s) privately.`, tone: 'ok' });
      setProposals(await api.listProposals(activeDocId));
      setSessions(await api.listSessions(activeDocId));
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
    } finally {
      setRunning(false);
    }
  };

  const handleSaveIdentity = async (payload: SaveIdentityPayload) => {
    if (!api) return;
    try {
      await api.saveIdentity(payload);
      setIdentities(await api.listIdentities());
      setStatus({ text: `Saved @${payload.handle}.`, tone: 'ok' });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
    }
  };

  const handleDeleteIdentity = async (id: string) => {
    if (!api) return;
    await api.deleteIdentity(id);
    setIdentities(await api.listIdentities());
    setStatus({ text: 'Identity removed.', tone: 'ok' });
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-row">
          <h1>ldocs Companion</h1>
          {paired && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setPaired(false);
                setStatus({ text: 'Update bridge URL or pairing token.', tone: '' });
              }}
            >
              Settings
            </button>
          )}
        </div>
        <p className="muted">
          {!activeDocId
            ? 'Open a Google Doc tab to connect.'
            : docInfo
              ? `${docInfo.title} · ${docInfo.sections.length} section(s) · ${docInfo.openCommentCount} open comment(s)`
              : `Doc ${activeDocId}`}
        </p>
      </header>

      <div className={`status ${status.tone}`} role="status" aria-live="polite">
        {status.text}
      </div>

      {!paired ? (
        <main>
          <form className="card" onSubmit={(e) => void handlePair(e)}>
            <h2>Pair Local Bridge</h2>
            <p className="muted">
              Start the bridge (<code>pnpm --filter ldocs-companion start</code>) and paste the
              pairing token printed in your terminal.
            </p>
            <div className="field">
              <label htmlFor="bridge-url">Bridge URL</label>
              <input
                id="bridge-url"
                type="url"
                required
                value={bridgeUrl}
                onChange={(e) => setBridgeUrl(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pairing-token">Pairing token</label>
              <input
                id="pairing-token"
                type="password"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="64-character hex token from bridge startup"
              />
            </div>
            <button type="submit">Connect</button>
          </form>
        </main>
      ) : (
        <>
          <nav className="tabs" aria-label="Companion views">
            <button
              type="button"
              className="secondary"
              aria-pressed={tab === 'work'}
              onClick={() => setTab('work')}
            >
              Doc &amp; Staging
            </button>
            <button
              type="button"
              className="secondary"
              aria-pressed={tab === 'identities'}
              onClick={() => setTab('identities')}
            >
              Identities ({identities.length})
            </button>
            <button type="button" className="secondary" onClick={() => void refreshDocState()}>
              Refresh
            </button>
          </nav>

          <main style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {tab === 'identities' ? (
              <IdentityManager
                identities={identities}
                onSave={handleSaveIdentity}
                onDelete={handleDeleteIdentity}
              />
            ) : (
              <>
                <form className="card" onSubmit={(e) => void handleRun(e)}>
                  <h2>Run Agent</h2>
                  <div className="field">
                    <label htmlFor="agent-pick">Identity</label>
                    <select
                      id="agent-pick"
                      value={selectedIdentity?.id ?? ''}
                      onChange={(e) => setSelectedAgentId(e.target.value)}
                    >
                      {identities.map((id) => (
                        <option key={id.id} value={id.id}>
                          @{id.handle} — {id.displayName} ({id.harness}, {id.mode})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="prompt-box">Assignment</label>
                    <textarea
                      id="prompt-box"
                      rows={3}
                      required
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    />
                  </div>
                  <details>
                    <summary className="muted" style={{ cursor: 'pointer' }}>
                      Pinned upstream context (approved PDs / WRITING tickets)
                    </summary>
                    <div className="field" style={{ marginTop: 6 }}>
                      <label htmlFor="pinned-box">Upstream links or facts</label>
                      <textarea
                        id="pinned-box"
                        rows={2}
                        value={pinnedContext}
                        onChange={(e) => setPinnedContext(e.target.value)}
                        placeholder="Paste approved PD link or settled decisions…"
                      />
                    </div>
                  </details>
                  <button type="submit" disabled={!activeDocId || !selectedIdentity || running}>
                    {running ? 'Running…' : 'Run & Stage Privately'}
                  </button>
                </form>

                <SessionBar
                  docId={activeDocId}
                  selectedIdentity={selectedIdentity}
                  sessions={sessions}
                  watcherEnabled={watcherEnabled}
                  onCreateSession={async () => {
                    if (!api || !selectedIdentity) return;
                    await api.createSession(
                      activeUrl,
                      selectedIdentity.id,
                      pinnedContext.trim() || undefined,
                    );
                    setSessions(await api.listSessions(activeDocId));
                    setStatus({
                      text: `Warm session ready for @${selectedIdentity.handle}.`,
                      tone: 'ok',
                    });
                  }}
                  onStopSession={async (agentId) => {
                    if (!api || !activeDocId) return;
                    await api.stopSession(activeDocId, agentId);
                    setSessions(await api.listSessions(activeDocId));
                    setStatus({ text: 'Session stopped.', tone: 'ok' });
                  }}
                  onToggleWatcher={async (enabled) => {
                    if (!api || !activeDocId) return;
                    const res = await api.setWatcher(activeDocId, enabled);
                    setWatcherEnabled(res.enabled);
                    setStatus({
                      text: res.enabled
                        ? '@handle watcher enabled for this Doc.'
                        : '@handle watcher paused.',
                      tone: 'ok',
                    });
                  }}
                />

                <StagingQueue
                  activeDocId={activeDocId}
                  proposals={proposals}
                  onUpdate={async (id, patch) => {
                    if (!api || !activeDocId) return;
                    await api.updateProposal(activeDocId, id, patch);
                    setProposals(await api.listProposals(activeDocId));
                  }}
                  onDelete={async (id) => {
                    if (!api || !activeDocId) return;
                    await api.deleteProposal(activeDocId, id);
                    setProposals(await api.listProposals(activeDocId));
                  }}
                  onPost={async (id) => {
                    if (!api || !activeDocId) return;
                    try {
                      await api.postProposal(activeDocId, id);
                      setStatus({ text: 'Posted to Google Docs.', tone: 'ok' });
                    } catch (err) {
                      setStatus({
                        text: err instanceof Error ? err.message : String(err),
                        tone: 'error',
                      });
                    }
                    setProposals(await api.listProposals(activeDocId));
                  }}
                />
              </>
            )}
          </main>
        </>
      )}
    </div>
  );
}
