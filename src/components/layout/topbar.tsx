import { useEffect, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { desktopApi } from './desktop-api';

export function Topbar() {
  const [status, setStatus] = useState<Awaited<
    ReturnType<typeof desktopApi.getStatus>
  > | null>(null);
  const [statusError, setStatusError] = useState('');

  async function refreshStatus() {
    try {
      setStatus(await desktopApi.getStatus());
      setStatusError('');
    } catch (reason) {
      setStatusError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const connected = status?.connected === true;
  const online = status?.online === true;
  const syncError = status?.syncError ?? status?.outboxError ?? null;
  const stateLabel = !status?.configured
    ? 'Not paired'
    : !online
      ? 'Offline'
      : syncError
        ? 'Sync issue'
        : connected
          ? 'Network online'
          : 'Connecting to server';

  return (
    <header className="topbar">
      <div
        className={`topbar-state ${connected && online && !syncError ? 'is-online' : ''}`}
      >
        {connected && online ? <Cloud size={16} /> : <CloudOff size={16} />}
        <span>{stateLabel}</span>
        {status?.pendingCount ? (
          <span className="sync-pending">{status.pendingCount} pending</span>
        ) : null}
        {status?.conflictCount ? (
          <span
            className="sync-conflict"
            title={syncError ?? 'Some changes need review'}
          >
            {status.conflictCount} needs review
          </span>
        ) : null}
        {syncError ? (
          <span
            className="sync-error sync-error-inline"
            role="status"
            title={syncError}
          >
            Sync issue: {syncError}
          </span>
        ) : null}
        {statusError ? (
          <span className="sync-error sync-error-inline" role="alert">
            Sync status unavailable: {statusError}
          </span>
        ) : null}
      </div>
      <div className="topbar-meta">
        {status?.role ? (
          <span className="role-badge">
            {status.role === 'owner' ? 'Owner' : 'Cashier'}
          </span>
        ) : null}
      </div>
    </header>
  );
}
