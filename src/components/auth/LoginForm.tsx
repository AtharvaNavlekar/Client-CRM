import React, { useState } from 'react';
import { Mail, Eye, EyeOff, AlertCircle, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AuthBrand } from './AuthBrand';

export type AuthView = 'login' | 'signup' | 'forgot';

interface LoginFormProps {
  view: AuthView;
  setView: (v: AuthView) => void;
  themeToggle?: React.ReactNode;
}

export const LoginForm: React.FC<LoginFormProps> = ({ view, setView, themeToggle }) => {
  const { login, sessionExpiredMessage, clearSessionExpiredMessage } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    clearSessionExpiredMessage();

    if (!email.trim() || !password) {
      setError('Please provide both your work email and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login(email.trim(), password, mfaCode || undefined, rememberMe);
    } catch (err: any) {
      setError(
        err?.data?.error ||
          err?.message ||
          'Invalid authentication credentials. Please verify your email and password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col justify-between h-full w-full max-w-md mx-auto py-2">
      {/* Top Header: Brand Identity, Theme Toggle & Nav Tabs */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6 sm:pb-8">
          <AuthBrand />

          <div className="flex items-center gap-2">
            {themeToggle}
            <nav className="flex items-center space-x-2" aria-label="Authentication Options">
              <button
                type="button"
                onClick={() => setView('signup')}
                className={`min-h-[40px] px-4 py-1.5 rounded-full font-medium text-xs sm:text-sm transition-colors cursor-pointer ${
                  view === 'signup'
                    ? 'bg-[#00695C] dark:bg-[#80D5C4] text-white dark:text-[#003830] shadow-xs'
                    : 'bg-white dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] hover:border-[#00695C]'
                }`}
              >
                Sign Up
              </button>
              <button
                type="button"
                onClick={() => setView('login')}
                className={`min-h-[40px] px-4 py-1.5 rounded-full font-medium text-xs sm:text-sm transition-colors cursor-pointer ${
                  view === 'login'
                    ? 'bg-[#00695C] dark:bg-[#80D5C4] text-white dark:text-[#003830] shadow-xs'
                    : 'bg-white dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] hover:border-[#00695C]'
                }`}
              >
                Log In
              </button>
            </nav>
          </div>
        </div>

        {/* Section Heading & Subtitle */}
        <div className="space-y-1.5 mb-6 text-left">
          <h1
            id="modal-login-title"
            className="text-3xl sm:text-4xl font-extrabold text-[#18211F] dark:text-[#F1F5F3] tracking-tight font-heading"
          >
            Welcome Back
          </h1>
          <p className="text-xs sm:text-sm text-[#52605C] dark:text-[#AFBBB7] font-normal leading-relaxed">
            Sign in to continue to your DialPulse workspace.
          </p>
        </div>

        {/* Notification & Inline Error Banners */}
        {sessionExpiredMessage && (
          <div className="flex items-start space-x-2.5 p-3.5 mb-5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs text-left">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <span>{sessionExpiredMessage}</span>
          </div>
        )}

        {error && (
          <div
            id="login-form-error"
            role="alert"
            aria-live="assertive"
            className="flex items-start space-x-2.5 p-3.5 mb-5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs text-left"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Form Inputs */}
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Email Address */}
          <div className="space-y-1.5 text-left">
            <label
              htmlFor="login-email-input"
              className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]"
            >
              Email Address
            </label>
            <div className="relative flex items-center">
              <input
                id="login-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your work email"
                autoComplete="email"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'login-form-error' : undefined}
                className="w-full min-h-[44px] pl-4 pr-11 py-3 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 hover:border-[#00695C] dark:hover:border-[#80D5C4] focus:outline-none focus:ring-2 focus:ring-[#00695C]/25 dark:focus:ring-[#80D5C4]/30 focus:border-[#00695C] dark:focus:border-[#80D5C4] shadow-xs login-input"
              />
              <Mail
                className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] absolute right-3.5 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Password */}
          <div className="space-y-1.5 text-left">
            <label
              htmlFor="login-password-input"
              className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]"
            >
              Password
            </label>
            <div className="relative flex items-center">
              <input
                id="login-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'login-form-error' : undefined}
                className="w-full min-h-[44px] pl-4 pr-12 py-3 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 hover:border-[#00695C] dark:hover:border-[#80D5C4] focus:outline-none focus:ring-2 focus:ring-[#00695C]/25 dark:focus:ring-[#80D5C4]/30 focus:border-[#00695C] dark:focus:border-[#80D5C4] shadow-xs login-input"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-1.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#52605C] dark:text-[#AFBBB7] hover:text-[#18211F] dark:hover:text-[#F1F5F3] p-1 cursor-pointer transition-colors"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1.5 text-left">
            <label
              htmlFor="login-mfa-code"
              className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]"
            >
              Authenticator or recovery code (if enrolled)
            </label>
            <input
              id="login-mfa-code"
              autoComplete="one-time-code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.trim().slice(0, 32))}
              className="w-full min-h-[44px] px-4 py-3 text-base sm:text-sm font-mono rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 focus:outline-none focus:ring-2 focus:ring-[#00695C]/25 dark:focus:ring-[#80D5C4]/30 focus:border-[#00695C] dark:focus:border-[#80D5C4]"
              placeholder="6-digit authenticator or backup code"
            />
          </div>

          {/* Remember Me and Forgot Password */}
          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center space-x-2.5 min-h-[40px] cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-[#D8E0DD] dark:border-[#34403C] text-[#00695C] focus:ring-[#00695C]/30 cursor-pointer accent-[#00695C]"
              />
              <span className="text-xs text-[#52605C] dark:text-[#AFBBB7] font-medium group-hover:text-[#18211F] dark:group-hover:text-[#F1F5F3] transition-colors">
                Remember me
              </span>
            </label>
            <button
              type="button"
              onClick={() => setView('forgot')}
              className="min-h-[40px] inline-flex items-center text-xs text-[#00695C] dark:text-[#80D5C4] hover:underline font-semibold cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          {/* Primary Action Button */}
          <button
            id="btn-login-submit"
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[44px] flex items-center justify-center space-x-2 py-3.5 px-6 rounded-xl bg-navy hover:bg-navy-hover dark:bg-[#80D5C4] dark:hover:bg-[#6AC8B5] text-white dark:text-[#003830] font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-[#00695C] disabled:opacity-60 shadow-sm cursor-pointer mt-3 login-submit-btn"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Logging in...</span>
              </>
            ) : (
              <span>Log In</span>
            )}
          </button>
        </form>
      </div>

      {/* Footer Support Info */}
      <div className="pt-6 border-t border-[#D8E0DD] dark:border-[#34403C] text-center">
        <p className="text-xs text-[#52605C] dark:text-[#AFBBB7]">
          DialPulse Enterprise CRM Platform &bull; Secure Encrypted Session
        </p>
      </div>
    </div>
  );
};
