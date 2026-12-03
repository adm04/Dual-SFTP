import { ChevronRight, CircleAlert, CircleCheck, LoaderCircle, Plug } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSession } from '@/contexts/SessionContext';
import { cn } from '@/lib/utils';
import { parseTarget } from '@/lib/target';
import { errorMessage } from '@/services/socket';
import type { ConnectionInput, Side } from '@/types';
import { AuthenticationSelector, type AuthFields } from './AuthenticationSelector';

const EMPTY_AUTH: AuthFields = { method: 'password', password: '', privateKey: '', passphrase: '' };

/**
 * Credentials live in this component's state only. When the connection succeeds the
 * panel swaps to the file explorer, this component unmounts, and the values are gone.
 */
export function ConnectionForm({ side }: { side: Side }) {
  const id = useId();
  const { connect, test, statuses, link } = useSession();
  const status = statuses[side];
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('');
  const [auth, setAuth] = useState<AuthFields>(EMPTY_AUTH);
  const [rootPath, setRootPath] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'test' | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // The host field is never rewritten. A user or port typed into it (`user@host:port`)
  // fills the Username and Port fields, which stay editable.
  const target = parseTarget(host);
  const effectiveUser = username.trim();
  const onHostChange = (value: string) => {
    setHost(value);
    const t = parseTarget(value);
    if (t.username) setUsername(t.username);
    if (t.port) setPort(t.port);
  };

  const portNumber = Number(port);
  const portValid = Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65535;
  const authValid = auth.method === 'password' ? auth.password.length > 0 : auth.privateKey.trim().length > 0;
  const canSubmit = link === 'online' && target.host && effectiveUser && portValid && authValid && !busy;

  const buildInput = (): ConnectionInput => ({
    host: target.host,
    port: portNumber,
    username: effectiveUser,
    auth:
      auth.method === 'password'
        ? { type: 'password', password: auth.password }
        : { type: 'key', privateKey: auth.privateKey, ...(auth.passphrase ? { passphrase: auth.passphrase } : {}) },
    ...(rootPath.trim() ? { rootPath: rootPath.trim() } : {}),
    ...(fingerprint.trim() ? { expectedFingerprint: fingerprint.trim() } : {}),
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy('connect');
    setTestResult(null);
    try {
      await connect(side, buildInput());
    } catch {
      /* the failure is shown from the status pushed by the server */
    } finally {
      setBusy(null);
    }
  };

  const onTest = async () => {
    if (!canSubmit) return;
    setBusy('test');
    setTestResult(null);
    try {
      const r = await test(side, buildInput());
      setTestResult({ ok: true, text: `Connection works. Host key ${r.fingerprint}` });
    } catch (err) {
      setTestResult({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const failure = status.state === 'failed' ? status.error : status.state === 'disconnected' ? status.error : undefined;
  const disabled = busy !== null;

  return (
    <form onSubmit={onSubmit} autoComplete="off" className="mx-auto w-full max-w-md space-y-4" aria-labelledby={`${id}-title`}>
      <div>
        <h2 id={`${id}-title`} className="text-base font-semibold">
          Connect Server {side}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">SSH File Transfer Protocol over an encrypted connection.</p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-host`}>Host</Label>
          <Input
            id={`${id}-host`}
            value={host}
            onChange={(e) => onHostChange(e.target.value)}
            placeholder="sftp.example.com or user@203.0.113.5"
            autoCapitalize="off"
            spellCheck={false}
            disabled={disabled}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-port`}>Port</Label>
          <Input
            id={`${id}-port`}
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
            inputMode="numeric"
            aria-invalid={!portValid}
            disabled={disabled}
            className="font-mono"
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${id}-user`}>Username</Label>
        <Input
          id={`${id}-user`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="off"
          spellCheck={false}
          disabled={disabled}
          required
        />
      </div>

      <AuthenticationSelector value={auth} onChange={setAuth} disabled={disabled} />

      <div>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground"
          aria-expanded={advanced}
          aria-controls={`${id}-advanced`}
          onClick={() => setAdvanced((a) => !a)}
        >
          <ChevronRight className={cn('size-4 transition-transform', advanced && 'rotate-90')} aria-hidden="true" />
          Advanced
        </button>
        {advanced && (
          <div id={`${id}-advanced`} className="mt-3 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-root`}>Root directory</Label>
              <Input
                id={`${id}-root`}
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="/"
                className="font-mono"
                spellCheck={false}
                disabled={disabled}
              />
              <p className="text-xs text-muted-foreground">Browsing and transfers stay inside this folder.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-fp`}>Expected host key fingerprint</Label>
              <Input
                id={`${id}-fp`}
                value={fingerprint}
                onChange={(e) => setFingerprint(e.target.value)}
                placeholder="SHA256:..."
                className="font-mono text-xs"
                spellCheck={false}
                disabled={disabled}
              />
              <p className="text-xs text-muted-foreground">
                Pins the server identity. Find it with <code className="font-mono">ssh-keygen -lf</code> on the host key.
              </p>
            </div>
          </div>
        )}
      </div>

      {(failure || testResult) && (
        <div
          role="alert"
          className={cn(
            'flex gap-2 rounded-md border p-3 text-sm',
            testResult?.ok ? 'border-success/30 text-foreground' : 'border-destructive/40 text-foreground',
          )}
        >
          {testResult?.ok ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          ) : (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          )}
          <span className="min-w-0 break-words">{testResult ? testResult.text : failure?.message}</span>
        </div>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={!canSubmit} className="flex-1">
          {busy === 'connect' ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Plug aria-hidden="true" />}
          {busy === 'connect' ? 'Connecting' : 'Connect'}
        </Button>
        <Button type="button" variant="outline" disabled={!canSubmit} onClick={onTest}>
          {busy === 'test' && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          Test connection
        </Button>
      </div>
    </form>
  );
}
