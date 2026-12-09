import React, { useState } from 'react';
import { api } from '../../services/api';

export function AccountSecurity() {
  const [status, setStatus] = useState<{ enabled: boolean; available: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function load() {
    try { setStatus(await api.mfaStatus()); } catch { setMessage('Unable to load account security.'); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!status || busy) return;
    setBusy(true); setMessage('');
    try {
      const action = status.enabled ? 'step-up' : secret ? 'confirm' : 'start';
      const result = await api.mfaAction(action, password, code);
      if (action === 'start') { setSecret(result.secret || ''); setMessage('Add this setup key manually to your authenticator: time based, SHA-1, 6 digits, 30 seconds.'); }
      else { setSecret(''); setMessage(action === 'confirm' ? 'MFA enabled. Sign in again using a new code.' : 'Verified for five minutes. Retry the protected action.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Verification failed.'); }
    finally { setBusy(false); setPassword(''); setCode(''); }
  }
  return <details className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" onToggle={e => { if (e.currentTarget.open) void load(); else { setPassword(''); setCode(''); setSecret(''); } }}>
    <summary className="text-sm font-semibold cursor-pointer">Account security</summary>
    <div className="max-h-[45vh] overflow-auto py-2 text-sm">
      {!status ? <p>Loading account security…</p> : !status.available ? <p>Authenticator setup is unavailable. Contact your administrator.</p> :
      <form onSubmit={submit} className="flex flex-col gap-2 max-w-md">
        <p>{status.enabled ? 'Authenticator enabled. Verify again before sensitive actions.' : 'Set up authenticator MFA. Keep your setup key private. Recovery is not yet available; use a test account until the recovery process is approved.'}</p>
        {secret && <code className="break-all select-all p-2 bg-slate-100 dark:bg-slate-800">{secret}</code>}
        <label>Current password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="block w-full p-2 rounded border" /></label>
        {(status.enabled || secret) && <label>New authenticator code<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} className="block w-full p-2 rounded border" /></label>}
        <button type="submit" disabled={busy} className="p-2 rounded bg-teal-700 text-white">{status.enabled ? 'Verify for sensitive actions' : secret ? 'Confirm and sign out' : 'Generate setup key'}</button>
      </form>}
      {message && <p role="status" className="mt-2">{message}</p>}
    </div>
  </details>;
}
