import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  const activeDocIdRef = useRef(activeDocId);
  const activeUrlRef = useRef(activeUrl);
  useEffect(() => {
    activeDocIdRef.current = activeDocId;
    activeUrlRef.current = activeUrl;
  }, [activeDocId, activeUrl]);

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
    let currentWindowId: number | undefined;

    if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
      void chrome.windows.getCurrent().then((win) => {
        if (!cancelled) currentWindowId = win?.id;
      });
    }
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
    const listener = (msg: { type?: string; url?: string; windowId?: number }) => {
      if (msg?.type !== 'ACTIVE_TAB') return;
      if (
        currentWindowId !== undefined &&
        msg.windowId !== undefined &&
        msg.windowId !== currentWindowId
      ) {
        return;
      }
      setActiveUrl(msg.url ?? '');
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => {
      cancelled = true;
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, []);

  const refreshDocState = useCallback(async () => {
    if (!api) return;
    const reqDocId = activeDocIdRef.current;
    const reqUrl = activeUrlRef.current;
    try {
      const ids = await api.listIdentities();
      setIdentities(ids);
      setSelectedAgentId((prev) => (ids.some((i) => i.id === prev) ? prev : (ids[0]?.id ?? '')));
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
      return;
    }

    if (!reqDocId) {
      setDocInfo(null);
      setSessions([]);
      setProposals([]);
      setWatcherEnabled(false);
      return;
    }

    try {
      const [info, sess, props] = await Promise.all([
        api.openDoc(reqUrl),
        api.listSessions(reqDocId),
        api.listProposals(reqDocId),
      ]);
      if (activeDocIdRef.current !== reqDocId) return;
      setDocInfo(info);
      setSessions(sess);
      setProposals(props);
      setWatcherEnabled(info.watcherEnabled);
      setStatus({ text: '', tone: '' });
    } catch (err) {
      if (activeDocIdRef.current === reqDocId) {
        setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
      }
    }
  }, [api]);

  // Key automatic doc fetch on activeDocId (not raw URL hash) to avoid re-fetching on heading jumps.
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    const reqDocId = activeDocId;
    const reqUrl = activeUrlRef.current || `https://docs.google.com/document/d/${reqDocId}/edit`;
    void (async () => {
      try {
        const ids = await api.listIdentities();
        if (cancelled) return;
        setIdentities(ids);
        setSelectedAgentId((prev) => (ids.some((i) => i.id === prev) ? prev : (ids[0]?.id ?? '')));
      } catch (err) {
        if (!cancelled) {
          setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
        }
        return;
      }

      if (!reqDocId) {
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
          api.openDoc(reqUrl),
          api.listSessions(reqDocId),
          api.listProposals(reqDocId),
        ]);
        if (cancelled || activeDocIdRef.current !== reqDocId) return;
        setDocInfo(info);
        setSessions(sess);
        setProposals(props);
        setWatcherEnabled(info.watcherEnabled);
        setStatus({ text: '', tone: '' });
      } catch (err) {
        if (!cancelled && activeDocIdRef.current === reqDocId) {
          setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, activeDocId]);

  useEffect(() => {
    if (!api) return;
    return api.subscribe((ev) => {
      const data = ev.data as Record<string, unknown>;
      if (ev.type === 'identities' && Array.isArray(data['identities'])) {
        setIdentities(data['identities'] as AgentIdentity[]);
      } else if (
        ev.type === 'proposals' &&
        data['docId'] === activeDocIdRef.current &&
        Array.isArray(data['proposals'])
      ) {
        setProposals(data['proposals'] as StagedProposal[]);
      } else if (
        ev.type === 'sessions' &&
        data['docId'] === activeDocIdRef.current &&
        Array.isArray(data['sessions'])
      ) {
        setSessions(data['sessions'] as SessionSummary[]);
      } else if (
        ev.type === 'mention' &&
        data['docId'] === activeDocIdRef.current &&
        data['state'] === 'failed'
      ) {
        setStatus({
          text: `@${String(data['handle'])} could not answer a comment: ${String(data['error'])}`,
          tone: 'error',
        });
      } else if (ev.type === 'watcher' && data['docId'] === activeDocIdRef.current) {
        setWatcherEnabled(Boolean(data['enabled']));
      }
    });
  }, [api]);

  const reportError = (err: unknown) => {
    setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
  };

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
      reportError(err);
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!api || !activeDocId || !selectedIdentity) return;
    const runDocId = activeDocId;
    const runUrl = activeUrl;
    setRunning(true);
    setStatus({ text: `Running @${selectedIdentity.handle}…`, tone: '' });
    try {
      const out = await api.runAgent(
        runUrl,
        selectedIdentity.id,
        prompt.trim(),
        pinnedContext.trim() || undefined,
      );
      if (activeDocIdRef.current !== runDocId) return;
      setStatus({ text: `Staged ${out.proposals.length} proposal(s) privately.`, tone: 'ok' });
      const [nextProps, nextSess] = await Promise.all([
        api.listProposals(runDocId),
        api.listSessions(runDocId),
      ]);
      if (activeDocIdRef.current !== runDocId) return;
      setProposals(nextProps);
      setSessions(nextSess);
    } catch (err) {
      if (activeDocIdRef.current === runDocId) reportError(err);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveIdentity = async (payload: SaveIdentityPayload): Promise<boolean> => {
    if (!api) return false;
    try {
      await api.saveIdentity(payload);
      setIdentities(await api.listIdentities());
      setStatus({ text: `Saved @${payload.handle}.`, tone: 'ok' });
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  };

  const handleDeleteIdentity = async (id: string) => {
    if (!api) return;
    try {
      await api.deleteIdentity(id);
      setIdentities(await api.listIdentities());
      setStatus({ text: 'Identity removed.', tone: 'ok' });
    } catch (err) {
      reportError(err);
    }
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
                    if (!api || !selectedIdentity || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      await api.createSession(
                        activeUrl,
                        selectedIdentity.id,
                        pinnedContext.trim() || undefined,
                      );
                      if (activeDocIdRef.current !== docIdSnap) return;
                      setSessions(await api.listSessions(docIdSnap));
                      setStatus({
                        text: `Warm session ready for @${selectedIdentity.handle}.`,
                        tone: 'ok',
                      });
                    } catch (err) {
                      reportError(err);
                    }
                  }}
                  onStopSession={async (agentId) => {
                    if (!api || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      await api.stopSession(docIdSnap, agentId);
                      if (activeDocIdRef.current !== docIdSnap) return;
                      setSessions(await api.listSessions(docIdSnap));
                      setStatus({ text: 'Session stopped.', tone: 'ok' });
                    } catch (err) {
                      reportError(err);
                    }
                  }}
                  onToggleWatcher={async (enabled) => {
                    if (!api || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      const res = await api.setWatcher(docIdSnap, enabled);
                      if (activeDocIdRef.current !== docIdSnap) return;
                      setWatcherEnabled(res.enabled);
                      setStatus({
                        text: res.enabled
                          ? '@handle watcher enabled for this Doc.'
                          : '@handle watcher paused.',
                        tone: 'ok',
                      });
                    } catch (err) {
                      reportError(err);
                    }
                  }}
                />

                <StagingQueue
                  activeDocId={activeDocId}
                  proposals={proposals}
                  onUpdate={async (id, patch) => {
                    if (!api || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      await api.updateProposal(docIdSnap, id, patch);
                      if (activeDocIdRef.current === docIdSnap) {
                        setProposals(await api.listProposals(docIdSnap));
                      }
                    } catch (err) {
                      reportError(err);
                      throw err;
                    }
                  }}
                  onDelete={async (id) => {
                    if (!api || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      await api.deleteProposal(docIdSnap, id);
                      if (activeDocIdRef.current === docIdSnap) {
                        setProposals(await api.listProposals(docIdSnap));
                      }
                    } catch (err) {
                      reportError(err);
                    }
                  }}
                  onPost={async (id) => {
                    if (!api || !activeDocId) return;
                    const docIdSnap = activeDocId;
                    try {
                      await api.postProposal(docIdSnap, id);
                      if (activeDocIdRef.current === docIdSnap) {
                        setStatus({ text: 'Posted to Google Docs.', tone: 'ok' });
                      }
                    } catch (err) {
                      if (activeDocIdRef.current === docIdSnap) reportError(err);
                    }
                    try {
                      if (activeDocIdRef.current === docIdSnap) {
                        setProposals(await api.listProposals(docIdSnap));
                      }
                    } catch {
                      // Status already reported above.
                    }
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
