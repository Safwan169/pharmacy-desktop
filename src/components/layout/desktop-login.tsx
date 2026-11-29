import { useState, type FormEvent } from 'react';
import { Pill, ShieldCheck } from 'lucide-react';
import { desktopApi } from './desktop-api';
import type { DesktopStatus } from '../../preload';
import { Button } from '../ui/button';
import { Card, CardBody, CardHeader } from '../ui/card';
import { Input } from '../ui/input';

type Props = {
  status: DesktopStatus;
  onConnected: () => Promise<void>;
};

export function DesktopLogin({ status, onConnected }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [configured, setConfigured] = useState(status.configured);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await desktopApi.loginAndPair({
        email,
        password,
      });
      setConfigured(true);
      setPassword('');
      await onConnected();
    } catch (reason) {
      setPassword('');
      try {
        const latest = await desktopApi.getStatus();
        setConfigured(latest.configured);
        if (latest.connected) {
          await onConnected();
          return;
        }
      } catch {
        setError(reason instanceof Error ? reason.message : String(reason));
        return;
      }
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function retryInitialSync() {
    setBusy(true);
    setError('');
    try {
      await desktopApi.syncNow();
      await onConnected();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signInAgain() {
    setBusy(true);
    setError('');
    try {
      await desktopApi.forgetCredentials();
      setConfigured(false);
      setPassword('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="desktop-login-page">
      <div className="desktop-login-brand">
        <div className="desktop-login-mark">
          <Pill size={25} />
        </div>
        <span className="eyebrow">PHARMACY DESKTOP</span>
        <h1>Welcome to your counter</h1>
        <p>Connect once. Keep working when the internet is unavailable.</p>
      </div>

      <Card className="desktop-login-card">
        <CardHeader
          title={configured ? 'Finish connecting this device' : 'Sign in once'}
          description={
            configured
              ? 'The device is paired, but its first catalogue download has not completed.'
              : 'Sign in with your pharmacy account. Your permissions are read from the backend.'
          }
        />
        <CardBody>
          {configured ? (
            <div className="desktop-login-retry">
              <p>
                Your device token is already saved securely. Retry the initial
                download; you do not need to enter your password again.
              </p>
              <Button
                variant="primary"
                onClick={() => void retryInitialSync()}
                disabled={busy}
              >
                {busy ? 'Connecting…' : 'Retry catalogue download'}
              </Button>
              <Button onClick={() => void signInAgain()} disabled={busy}>
                Sign in again
              </Button>
            </div>
          ) : (
            <form className="desktop-login-form" onSubmit={submit}>
              <label>
                Email
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="username"
                />
              </label>
              <label>
                Password
                <Input
                  type="password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              {error ? (
                <p className="desktop-login-error" role="alert">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                variant="primary"
                className="desktop-login-submit"
                disabled={busy}
              >
                {busy ? 'Verifying account…' : 'Sign in'}
              </Button>
            </form>
          )}
          {error && configured ? (
            <p className="desktop-login-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="desktop-login-security">
            <ShieldCheck size={18} />
            <span>
              Your password is checked by the backend and is not saved. Only the
              revocable device token is kept in Windows secure storage.
            </span>
          </div>
        </CardBody>
      </Card>
    </main>
  );
}
