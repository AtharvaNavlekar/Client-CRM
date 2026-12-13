import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Lock,
  Info,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

interface AccountSecurityProps {
  setupOnly?: boolean;
  variant?: 'inline' | 'panel';
}

interface MfaStatusState {
  enabled: boolean;
  available: boolean;
  setupOnly: boolean;
}

export const AccountSecurity: React.FC<AccountSecurityProps> = ({
  setupOnly = false,
  variant = 'panel',
}) => {
  const { currentUser, securityContext } = useAuth();
  const [status, setStatus] = useState<MfaStatusState | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setLoadError(null);
    try {
      const next = await api.mfaStatus();
      setStatus(next);
    } catch (err: any) {
      setStatus(null);
      setLoadError(
        err?.message || 'Unable to verify multi-factor authentication status right now.'
      );
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const run = async (action: 'start' | 'confirm' | 'step-up' | 'recovery-codes') => {
    if (!status) return;
    setBusy(true);
    setMessage(null);
    try {
      const data = await api.mfaAction(action, password, code);
      if (data.secret) setSecret(data.secret);
      if (data.recoveryCodes) setRecoveryCodes(data.recoveryCodes);
      if (action === 'confirm') {
        setSecret('');
        setStatus({ ...status, enabled: true, setupOnly: false });
        setMessage({
          text: 'MFA enabled. Save your recovery codes before continuing — you will sign in again.',
          tone: 'success',
        });
      } else if (action === 'step-up') {
        setMessage({ text: 'MFA verification confirmed for this session.', tone: 'success' });
      } else if (action === 'recovery-codes') {
        setMessage({
          text: 'Recovery codes rotated. Store these codes securely.',
          tone: 'success',
        });
      } else if (action === 'start') {
        setMessage({
          text: 'Authenticator setup key generated. Add it to your authenticator app and confirm below.',
          tone: 'success',
        });
      }
      setCode('');
    } catch (err: any) {
      setMessage({
        text: err?.message || 'Security verification failed. Please check your credentials.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const renderContent = () => {
    if (loadingStatus) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="space-y-3 py-2"
          data-testid="account-security-loading"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[var(--md-sys-color-surface-container)] animate-pulse motion-reduce:animate-none" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3.5 w-48 rounded bg-[var(--md-sys-color-surface-container)] animate-pulse motion-reduce:animate-none" />
              <div className="h-3 w-72 max-w-full rounded bg-[var(--md-sys-color-surface-container)] animate-pulse motion-reduce:animate-none" />
            </div>
          </div>
          <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
            Checking session security and authenticator enrollment status...
          </p>
        </div>
      );
    }

    if (loadError || !status) {
      return (
        <div
          role="alert"
          className="space-y-3"
          data-testid="account-security-error"
        >
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Security status temporarily unavailable</p>
              <p>{loadError || 'The server did not return account security policy details.'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchStatus()}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#202825] hover:bg-[var(--md-sys-color-surface-container)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry security check</span>
          </button>
        </div>
      );
    }

    if (!setupOnly && !status.available) {
      return (
        <div className="space-y-4 text-xs" data-testid="account-security-unavailable">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#CCE8E1]/70 dark:bg-[#004F46]/60 text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-sm text-[var(--md-sys-color-on-surface)]">
                  Session &amp; Account Security
                </p>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  Your session is protected by server-side RBAC, CSRF validation, and tenant isolation.
                </p>
              </div>
            </div>
            <span className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold border bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800">
              Password Protected
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/80">
            <div>
              <dt className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                Signed-in account
              </dt>
              <dd className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] mt-0.5 truncate">
                {currentUser?.email || 'Authenticated user'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                Assigned role
              </dt>
              <dd className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] mt-0.5 uppercase">
                {currentUser?.role || securityContext?.actorRole || 'Member'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                TOTP Multi-Factor Authentication
              </dt>
              <dd className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] mt-0.5">
                {status.enabled ? 'Enrolled' : 'Not enabled on this environment / role'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                Session transport
              </dt>
              <dd className="text-xs font-semibold text-[var(--md-sys-color-on-surface)] mt-0.5 inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Authenticated server session</span>
              </dd>
            </div>
          </dl>

          <div className="flex items-start gap-2 p-3 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <p className="leading-relaxed">
              Authenticator app enrollment (TOTP) is only enabled when your workspace security policy activates MFA for your role and server encryption keys are provisioned. Contact your IT Administrator or Owner to change MFA policy requirements.
            </p>
          </div>
        </div>
      );
    }

    const isSetupSession = Boolean(setupOnly || status.setupOnly);
    const requiresEnrollmentFlow = !status.enabled || isSetupSession;
    const isReplacementFlow = isSetupSession && status.enabled;

    return (
      <div className="space-y-4 text-xs" data-testid="account-security-mfa">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--md-sys-color-outline-variant)]">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#CCE8E1]/70 dark:bg-[#004F46]/60 text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold text-sm text-[var(--md-sys-color-on-surface)]">
                Multi-Factor Authentication (TOTP)
              </p>
              <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                {isReplacementFlow
                  ? 'You signed in with a one-time recovery code. Enroll and confirm a replacement authenticator app before accessing your workspace.'
                  : !requiresEnrollmentFlow
                  ? 'Authenticator app protection is active on your account. Verify your current password and code to step up or rotate recovery codes.'
                  : 'Enroll an authenticator app to protect sensitive administrative and compliance operations.'}
              </p>
            </div>
          </div>
          <span
            className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
              !requiresEnrollmentFlow
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {isReplacementFlow ? 'Replacement required' : !requiresEnrollmentFlow ? 'Enabled' : 'Not enrolled'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="account-security-password"
              className="block text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-1"
            >
              Current password
            </label>
            <input
              id="account-security-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter current password"
              autoComplete="current-password"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#101513] text-xs text-[var(--md-sys-color-on-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--md-sys-color-primary)]"
            />
          </div>

          {(!requiresEnrollmentFlow || secret) && (
            <div>
              <label
                htmlFor="account-security-code"
                className="block text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-1"
              >
                Authenticator or recovery code
              </label>
              <input
                id="account-security-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#101513] text-xs font-mono text-[var(--md-sys-color-on-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--md-sys-color-primary)]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {requiresEnrollmentFlow ? (
            <>
              <button
                type="button"
                disabled={busy || !password}
                onClick={() => void run('start')}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] disabled:opacity-50 transition-colors"
              >
                Start authenticator setup
              </button>
              {secret && (
                <button
                  type="button"
                  disabled={busy || !password || !code}
                  onClick={() => void run('confirm')}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  Confirm authenticator
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !password || !code}
                onClick={() => void run('step-up')}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                Verify MFA step-up
              </button>
              <button
                type="button"
                disabled={busy || !password || !code}
                onClick={() => void run('recovery-codes')}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#202825] hover:bg-[var(--md-sys-color-surface-container)] text-xs font-semibold text-[var(--md-sys-color-on-surface)] disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Rotate recovery codes</span>
              </button>
            </>
          )}
        </div>

        {secret && (
          <div className="p-3 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
            <p className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-1">
              Authenticator setup key (copy to your TOTP app):
            </p>
            <code
              data-testid="mfa-setup-secret"
              className="block font-mono text-xs text-[var(--md-sys-color-on-surface)] break-all select-all"
            >
              {secret}
            </code>
          </div>
        )}

        {recoveryCodes.length > 0 && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2">
            <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
              Save these one-time recovery codes now:
            </p>
            <ul
              data-testid="mfa-recovery-codes"
              className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-xs text-[var(--md-sys-color-on-surface)]"
            >
              {recoveryCodes.map((rc) => (
                <li
                  key={rc}
                  className="px-2 py-1 rounded bg-white/80 dark:bg-[#101513] border border-amber-200/80 dark:border-amber-800/80 select-all"
                >
                  {rc}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => api.finishMfaSetup()}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold"
            >
              Continue to sign in
            </button>
          </div>
        )}

        {message && (
          <div
            role={message.tone === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`p-3 rounded-lg border flex items-start gap-2 text-xs ${
              message.tone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {message.tone === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{message.text}</span>
          </div>
        )}
      </div>
    );
  };

  const body = renderContent();

  if (setupOnly) {
    return (
      <div className="max-w-xl bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] border border-[var(--md-sys-color-outline-variant)] rounded-2xl p-5">
        {body}
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <details className="px-4 py-2 text-xs border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#171D1B]">
        <summary className="cursor-pointer font-semibold">Account security</summary>
        <div className="pt-3">{body}</div>
      </details>
    );
  }

  return (
    <div className="bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] border border-[var(--md-sys-color-outline-variant)] rounded-xl p-4 sm:p-5">
      {body}
    </div>
  );
};
