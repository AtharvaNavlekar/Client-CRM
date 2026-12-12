import React, { useState } from 'react';
import { ShieldCheck, ArrowLeft, ArrowRight, Sun, Moon, CheckCircle2 } from 'lucide-react';
import { AuthBrand } from './AuthBrand';
import { LoginForm, AuthView } from './LoginForm';
import { AuthVisualPanel } from './AuthVisualPanel';
import { useTheme } from '../../context/ThemeContext';

const AuthThemeToggle: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      id="btn-auth-theme-toggle"
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#D8E0DD] dark:border-[#34403C] bg-[#F7F9F8] dark:bg-[#202825] text-[#18211F] dark:text-[#F1F5F3] hover:bg-[#F1F5F3] dark:hover:bg-[#293330] transition-colors cursor-pointer"
    >
      {theme === 'dark' ? (
        <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-[#52605C]" aria-hidden="true" />
      )}
    </button>
  );
};

export const LoginModal: React.FC = () => {
  const [view, setView] = useState<AuthView>('login');

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-[#005047] dark:bg-[#0B100E] p-3 sm:p-6 lg:p-8 py-4 sm:py-6 overflow-y-auto transition-colors">
      {/* Decorative Geometric Wave & Curve Background Pattern */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
        <svg
          className="absolute inset-0 w-full h-full opacity-20 dark:opacity-15"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          viewBox="0 0 1920 1080"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="tealWaveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#26C6DA" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#80DEEA" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <path
            d="M-100,200 C300,50 700,320 1100,140 C1500,-40 1700,200 2020,150"
            fill="none"
            stroke="url(#tealWaveGrad)"
            strokeWidth="2"
          />
          <path
            d="M-100,450 C400,250 850,550 1350,300 C1650,150 1850,420 2020,380"
            fill="none"
            stroke="url(#tealWaveGrad)"
            strokeWidth="1.75"
          />
          <path
            d="M-100,750 C350,900 850,550 1400,800 C1750,950 1900,650 2020,720"
            fill="none"
            stroke="url(#tealWaveGrad)"
            strokeWidth="1.5"
          />
          <circle
            cx="20%"
            cy="25%"
            r="380"
            fill="none"
            stroke="#26C6DA"
            strokeWidth="1"
            strokeDasharray="6 8"
            opacity="0.3"
          />
          <circle
            cx="80%"
            cy="75%"
            r="480"
            fill="none"
            stroke="#80DEEA"
            strokeWidth="1"
            strokeDasharray="8 10"
            opacity="0.25"
          />
        </svg>
      </div>

      {/* Main Centered Authentication Container */}
      <main
        id="main-content"
        className="relative z-10 flex flex-col lg:flex-row w-full sm:w-[92%] max-w-[1450px] min-h-0 lg:min-h-[600px] lg:h-[min(740px,90dvh)] lg:max-h-[92dvh] bg-white dark:bg-[#171D1B] rounded-3xl lg:rounded-[32px] overflow-hidden shadow-2xl shadow-teal-950/40 border border-white/20 dark:border-[#34403C] my-auto"
      >
        {/* Left Section: Authentication Form (~53% Desktop Width) */}
        <section
          className="w-full lg:w-[53%] bg-white dark:bg-[#171D1B] p-5 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-between overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="User Authentication Form"
        >
          {view === 'login' && <LoginForm view={view} setView={setView} themeToggle={<AuthThemeToggle />} />}
          {view === 'signup' && <SignUpForm view={view} setView={setView} themeToggle={<AuthThemeToggle />} />}
          {view === 'forgot' && <ForgotForm setView={setView} themeToggle={<AuthThemeToggle />} />}
        </section>

        {/* Right Section: Immersive Visual Experience Panel (~47% Desktop Width) */}
        <section
          className="hidden lg:flex lg:w-[47%] h-full p-3.5 pl-0 bg-white dark:bg-[#171D1B]"
          aria-label="Visual Overview and Enterprise Highlights"
        >
          <AuthVisualPanel />
        </section>
      </main>
    </div>
  );
};

/* --- Supplementary Flows: Sign Up & Password Recovery --- */

const SignUpForm: React.FC<{
  view: AuthView;
  setView: (v: AuthView) => void;
  themeToggle: React.ReactNode;
}> = ({ view, setView, themeToggle }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) {
      setFormError('Please provide your full name and corporate email address.');
      return;
    }
    setFormError(null);
    setSubmitted(true);
  };

  return (
    <div className="flex flex-col justify-between h-full w-full max-w-md mx-auto py-2">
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
                    : 'bg-white dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3]'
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
                    : 'bg-white dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3]'
                }`}
              >
                Log In
              </button>
            </nav>
          </div>
        </div>

        <div className="space-y-1.5 mb-6 text-left">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-[#18211F] dark:text-[#F1F5F3] tracking-tight font-heading">
            Request Access
          </h1>
          <p className="text-xs sm:text-sm text-[#52605C] dark:text-[#AFBBB7] leading-relaxed font-normal">
            Submit your professional details to initiate verified workspace provisioning.
          </p>
        </div>

        <div className="flex items-start space-x-2.5 p-3.5 mb-5 rounded-xl bg-[#F7F9F8] dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] text-xs text-left leading-relaxed">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
          <span>
            <strong>Corporate Governance:</strong> DialPulse user accounts are verified and provisioned by organization IT administrators. Self-service sign-up is disabled by enterprise policy.
          </span>
        </div>

        {submitted ? (
          <div
            role="status"
            aria-live="polite"
            className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs space-y-2"
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Provisioning instructions recorded</span>
            </div>
            <p className="leading-relaxed">
              Contact your organization&apos;s IT Administrator or Workspace Owner to provision <strong>{email}</strong> ({department || 'Sales Operations'}) via Workspace Settings &rarr; Roles &amp; Permissions.
            </p>
          </div>
        ) : (
          <form className="space-y-3.5" onSubmit={handleSubmit} noValidate>
            {formError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
                {formError}
              </div>
            )}
            <div className="space-y-3 text-left">
              <div className="space-y-1">
                <label htmlFor="signup-fullname" className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]">
                  Full Name
                </label>
                <input
                  id="signup-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Priya Iyer"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="signup-email" className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]">
                  Corporate Email
                </label>
                <input
                  id="signup-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@company.in"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="signup-department" className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]">
                  Department / Role
                </label>
                <input
                  id="signup-department"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Sales Team Lead — Mumbai Branch"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full flex items-center justify-center space-x-2 min-h-[44px] py-3 px-6 rounded-xl bg-[#00695C] hover:bg-[#005449] dark:bg-[#80D5C4] dark:hover:bg-[#6AC8B5] text-white dark:text-[#003830] font-semibold text-sm transition-colors cursor-pointer mt-3"
            >
              <span>Review Provisioning Steps</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        )}
      </div>

      <div className="pt-6 border-t border-[#D8E0DD] dark:border-[#34403C] text-center">
        <button
          type="button"
          onClick={() => setView('login')}
          className="min-h-[40px] inline-flex items-center space-x-1.5 text-xs text-[#52605C] dark:text-[#AFBBB7] font-medium hover:text-[#18211F] dark:hover:text-[#F1F5F3] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Return to Log In</span>
        </button>
      </div>
    </div>
  );
};

const ForgotForm: React.FC<{
  setView: (v: AuthView) => void;
  themeToggle: React.ReactNode;
}> = ({ setView, themeToggle }) => {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setFormError('Please enter your verified corporate email address.');
      return;
    }
    setFormError(null);
    setSubmitted(true);
  };

  return (
    <div className="flex flex-col justify-between h-full w-full max-w-md mx-auto py-2">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6 sm:pb-8">
          <AuthBrand />
          <div className="flex items-center gap-2">
            {themeToggle}
            <button
              type="button"
              onClick={() => setView('login')}
              className="min-h-[40px] px-4 py-1.5 rounded-full font-medium text-xs sm:text-sm bg-white dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] hover:bg-[#F7F9F8] dark:hover:bg-[#293330] transition-colors cursor-pointer"
            >
              Log In
            </button>
          </div>
        </div>

        <div className="space-y-1.5 mb-6 text-left">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-[#18211F] dark:text-[#F1F5F3] tracking-tight font-heading">
            Reset Password
          </h1>
          <p className="text-xs sm:text-sm text-[#52605C] dark:text-[#AFBBB7] leading-relaxed font-normal">
            Enter your verified corporate email to view enterprise password recovery instructions.
          </p>
        </div>

        <div className="flex items-start space-x-2.5 p-3.5 mb-5 rounded-xl bg-[#F7F9F8] dark:bg-[#202825] border border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] text-xs text-left leading-relaxed">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
          <span>
            <strong>Security Notice:</strong> In accordance with enterprise RBAC policy, password resets are verified by your workspace IT Administrator to protect tenant credentials.
          </span>
        </div>

        {submitted ? (
          <div
            role="status"
            aria-live="polite"
            className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs space-y-2"
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Recovery procedure confirmed</span>
            </div>
            <p className="leading-relaxed">
              For security, DialPulse does not disclose whether <strong>{email}</strong> is registered. Contact your Workspace Owner or IT Administrator to issue a verified credential reset.
            </p>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            {formError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
                {formError}
              </div>
            )}
            <div className="space-y-1.5 text-left">
              <label htmlFor="forgot-email" className="block text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3]">
                Verified Corporate Email
              </label>
              <input
                id="forgot-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.in"
                className="w-full min-h-[44px] px-4 py-3 text-base sm:text-sm rounded-xl border border-[#D8E0DD] dark:border-[#34403C] bg-white dark:bg-[#101513] text-[#18211F] dark:text-[#F1F5F3] placeholder-[#52605C]/70 dark:placeholder-[#AFBBB7]/70 focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
              />
            </div>

            <button
              type="submit"
              className="w-full flex items-center justify-center space-x-2 min-h-[44px] py-3 px-6 rounded-xl bg-[#00695C] hover:bg-[#005449] dark:bg-[#80D5C4] dark:hover:bg-[#6AC8B5] text-white dark:text-[#003830] font-semibold text-sm transition-colors cursor-pointer mt-3"
            >
              <span>Request Recovery Guidance</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        )}
      </div>

      <div className="pt-6 border-t border-[#D8E0DD] dark:border-[#34403C] text-center">
        <button
          type="button"
          onClick={() => setView('login')}
          className="min-h-[40px] inline-flex items-center space-x-1.5 text-xs text-[#52605C] dark:text-[#AFBBB7] font-medium hover:text-[#18211F] dark:hover:text-[#F1F5F3] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Return to Log In</span>
        </button>
      </div>
    </div>
  );
};
