import { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { desktopApi } from './desktop-api';

export function Topbar() {
  const [status, setStatus] = useState<Awaited<
    ReturnType<typeof desktopApi.getStatus>
  > | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function refreshStatus() {
    try {
      setStatus(await desktopApi.getStatus());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setOpen(true);
    }
  }

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  async function syncNow() {
    setBusy(true);
    setError('');
    try {
      await desktopApi.syncNow();
      await refreshStatus();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }

  async function signInAgain() {
    try {
      await desktopApi.forgetCredentials();
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setOpen(true);
    }
  }

  const connected = status?.connected === true;
  const online = status?.online === true;
  const stateLabel = !status?.configured
    ? 'Not paired'
    : !connected
      ? 'Initial sync needed'
      : online
        ? 'Network online'
        : 'Offline';

  return (
    <header className="topbar">
      <div className={`topbar-state ${connected && online ? 'is-online' : ''}`}>
        {connected && online ? <Cloud size={16} /> : <CloudOff size={16} />}
        <span>{stateLabel}</span>
        {status?.pendingCount ? (
          <span className="sync-pending">{status.pendingCount} pending</span>
        ) : null}
      </div>
      <div className="topbar-meta">
        {status?.role ? (
          <span className="role-badge">
            {status.role === 'owner' ? 'Owner' : 'Cashier'}
          </span>
        ) : null}
        {connected ? (
          <button
            type="button"
            className="sync-button"
            onClick={() => void syncNow()}
            disabled={busy || !online}
          >
            <RefreshCw size={14} className={busy ? 'sync-spinning' : ''} />
            Refresh catalogue
          </button>
        ) : null}
        <div className="language-switch" aria-label="Language">
          <button
            type="button"
            className="selected"
            aria-pressed="true"
            disabled
            title="English"
          >
            EN
          </button>
          <button
            type="button"
            disabled
            title="Bengali UI is not available yet"
          >
            বাংলা
          </button>
        </div>
        <button
          type="button"
          className="sync-button"
          onClick={() => {
            setOpen((value) => !value);
            setError('');
          }}
        >
          Device details
        </button>
      </div>
      {open ? (
        <section className="sync-panel" aria-label="Device connection details">
          <div className="sync-panel-heading">
            <div>
              <strong>Device connection</strong>
              <p>{stateLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
            >
              ×
            </button>
          </div>
          {status ? (
            <label className="sync-field">
              Device ID
              <input readOnly value={status.deviceUuid} />
            </label>
          ) : null}
          {error ? <p className="sync-error">{error}</p> : null}
          <div className="sync-notice">
            The login password is not stored. The device token is stored
            securely on this computer. Pending offline transactions are still
            local and are not uploaded yet.
            {status?.lastSyncAt ? (
              <span>
                Last catalogue update:{' '}
                {new Date(status.lastSyncAt).toLocaleString()}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="sync-reconnect"
            onClick={() => void signInAgain()}
          >
            Sign in again
          </button>
        </section>
      ) : null}
    </header>
  );
}
