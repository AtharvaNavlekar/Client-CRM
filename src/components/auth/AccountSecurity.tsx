import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';

export function AccountSecurity({ setupOnly = false }: { setupOnly?: boolean; key?: string }) {
  const [status, setStatus] = useState<{ enabled: boolean; available: boolean; setupOnly: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [recovery, setRecovery] = useState<string[]>([]);
  const [finishedSetup, setFinishedSetup] = useState(false);
  const [regenerate, setRegenerate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function load() {
    try { setStatus(await api.mfaStatus()); } catch { setMessage('Unable to load account security.'); }
  }
  useEffect(() => { if (setupOnly) void load(); }, [setupOnly]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!status || busy || finishedSetup) return;
    setBusy(true); setMessage('');
    try {
      const action = status.enabled && !status.setupOnly ? (regenerate ? 'recovery-codes' : 'step-up') : secret ? 'confirm' : 'start';
      const result = await api.mfaAction(action, password, code);
      if (action === 'start') { setSecret(result.secret || ''); setMessage('Add this setup key manually to your authenticator: time based, SHA-1, 6 digits, 30 seconds.'); }
      else if (action === 'confirm' || action === 'recovery-codes') {
        setSecret(''); setRecovery(result.recoveryCodes || []); setFinishedSetup(action === 'confirm');
        setMessage('Save the new recovery codes securely. They are displayed only once and each can be used once.');
      } else setMessage('Verified for five minutes. Retry the protected action.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Verification failed.'); }
    finally { setBusy(false); setPassword(''); setCode(''); }
  }
  return <details open={setupOnly ? true : undefined} className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" onToggle={e => { if (e.currentTarget.open && !finishedSetup && !recovery.length) void load(); else { setPassword(''); setCode(''); setSecret(''); } }}>
    <summary className="text-sm font-semibold cursor-pointer">Account security</summary>
    <div className="max-h-[60vh] overflow-auto py-2 text-sm">
      {recovery.length > 0 ? <div className="space-y-2">
        <p>Keep these codes offline and private. Replacing codes invalidates all previous codes.</p>
        <ul className="font-mono break-all">{recovery.map(item => <li key={item}>{item}</li>)}</ul>
        <button type="button" className="p-2 rounded bg-teal-700 text-white" onClick={() => { setRecovery([]); if (finishedSetup) api.finishMfaSetup(); }}>I saved the codes{finishedSetup ? ' — sign in again' : ''}</button>
      </div> : !status ? <p>Loading account security…</p> : !status.available ? <p>Authenticator setup is unavailable. Contact your administrator.</p> :
      <form onSubmit={submit} className="flex flex-col gap-2 max-w-md">
        <p>{status.enabled && !status.setupOnly ? 'Authenticator enabled. Verify again before sensitive actions.' : 'Set up or replace your authenticator. Keep your setup key private.'}</p>
        {secret && <code className="break-all select-all p-2 bg-slate-100 dark:bg-slate-800">{secret}</code>}
        <label>Current password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="block w-full p-2 rounded border" /></label>
        {((status.enabled && !status.setupOnly) || secret) && <label>New authenticator code<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} className="block w-full p-2 rounded border" /></label>}
        {status.enabled && !status.setupOnly && <label><input type="checkbox" checked={regenerate} onChange={e => setRegenerate(e.target.checked)} /> Replace recovery codes</label>}
        <button type="submit" disabled={busy} className="p-2 rounded bg-teal-700 text-white">{status.enabled && !status.setupOnly ? (regenerate ? 'Generate new recovery codes' : 'Verify for sensitive actions') : secret ? 'Confirm authenticator' : 'Generate setup key'}</button>
      </form>}
      {message && <p role="status" className="mt-2">{message}</p>}
    </div>
  </details>;
}
