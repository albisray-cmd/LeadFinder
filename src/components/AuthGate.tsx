import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Database,
  ShieldCheck,
  Layers,
  Sun,
  Moon,
  KeyRound,
} from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase.ts';
import type { UserProfile } from '../types/app.ts';

interface AuthGateProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onLocalAuth: (token: string, user: UserProfile) => void;
}

type AuthTab = 'signin' | 'signup' | 'setup';

const inputClass =
  'w-full px-3.5 py-2.5 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:focus:ring-[#14B8A6]/40 focus:border-[#0F766E] dark:focus:border-[#14B8A6]';

const labelClass =
  'block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5';

export function AuthGate({ theme, onToggleTheme, onLocalAuth }: AuthGateProps) {
  const [tab, setTab] = useState<AuthTab>('signin');
  const [pendingAdmins, setPendingAdmins] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sign in state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Public signup state (strictly regular 'user' role — no role selector)
  const [fullName, setFullName] = useState('');
  const [signupUsername, setSignupUsername] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  // Initial Master Admin setup state
  const [setupUsername, setSetupUsername] = useState<'zernyaj' | 'just_in'>('zernyaj');
  const [setupDisplayName, setSetupDisplayName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/master-admin-setup-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.pendingUsernames)) return;
        setPendingAdmins(data.pendingUsernames);
        if (data.pendingUsernames.length > 0) {
          setSetupUsername(
            data.pendingUsernames.includes('zernyaj') ? 'zernyaj' : 'just_in',
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message.replace(/^Firebase:\s*/i, '')
          : 'Unable to sign in right now. Please try again.';
      setError(message);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handlePasswordSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to sign in.');
      onLocalAuth(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: signupUsername.trim(),
          email: signupEmail.trim(),
          password: signupPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to create account.');
      onLocalAuth(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimMaster = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, string> = {
        username: setupUsername,
        password: setupPassword,
      };
      if (setupDisplayName.trim()) payload.displayName = setupDisplayName.trim();
      if (setupEmail.trim()) payload.email = setupEmail.trim();

      const res = await fetch('/api/auth/claim-master-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Setup failed.');
      onLocalAuth(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827] dark:bg-[#09090B] dark:text-[#FAFAFA] flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 h-16 border-b border-zinc-200 dark:border-zinc-800/80">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          Fieldmark
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight leading-[1.12] [text-wrap:balance]">
              Business discovery and lead enrichment for web agencies.
            </h1>
            <p className="text-[15px] leading-relaxed text-zinc-600 dark:text-zinc-400 max-w-xl">
              Discover live businesses via Geoapify Places, save individual prospects straight to
              your private pipeline, and manage accounts with strict role-based access controls.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <div className="space-y-1.5">
                <Database className="w-4 h-4 text-[#0F766E] dark:text-[#14B8A6]" />
                <div className="text-sm font-semibold">Normalized SQL</div>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  PostgreSQL storage for businesses, branches, contacts, and audit logs.
                </p>
              </div>
              <div className="space-y-1.5">
                <Layers className="w-4 h-4 text-[#0F766E] dark:text-[#14B8A6]" />
                <div className="text-sm font-semibold">Geoapify Primary</div>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Server-side Places search with caching, rate-limit handling, and per-row saving.
                </p>
              </div>
              <div className="space-y-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-[#14B8A6]" />
                <div className="text-sm font-semibold">3-Level RBAC</div>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Protected Master Admin, Administrator, and User permissions enforced server-side.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-3 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => {
                    setTab('signin');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === 'signin'
                      ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('signup');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === 'signup'
                      ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  Create Account
                </button>
                {pendingAdmins.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('setup');
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      tab === 'setup'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'text-amber-700 dark:text-amber-400 hover:bg-amber-500/10'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Master Admin Setup</span>
                  </button>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="text-xs leading-relaxed text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3.5 py-2.5"
                >
                  {error}
                </div>
              )}

              {tab === 'signin' && (
                <div className="space-y-4">
                  <form onSubmit={handlePasswordSignIn} className="space-y-3.5">
                    <div>
                      <label htmlFor="auth-identifier" className={labelClass}>
                        Username or Email
                      </label>
                      <input
                        id="auth-identifier"
                        type="text"
                        required
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="juan or juan@domain.com"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-password" className={labelClass}>
                        Password
                      </label>
                      <input
                        id="auth-password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={inputClass}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy || googleBusy}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                      {!busy && <ArrowRight className="w-4 h-4" />}
                    </button>
                  </form>

                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">or</span>
                    <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={googleBusy || busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>{googleBusy ? 'Opening Google Sign-In...' : 'Sign in with Google'}</span>
                  </button>
                </div>
              )}

              {tab === 'signup' && (
                <form onSubmit={handleRegister} className="space-y-3.5">
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-semibold tracking-tight">
                      Create a regular user account
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      New registrations receive standard User access to search businesses and
                      manage personal saved leads.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="signup-name" className={labelClass}>
                      Full Name
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Reyes"
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="signup-username" className={labelClass}>
                        Username
                      </label>
                      <input
                        id="signup-username"
                        type="text"
                        required
                        minLength={3}
                        maxLength={32}
                        value={signupUsername}
                        onChange={(e) => setSignupUsername(e.target.value)}
                        placeholder="alex_reyes"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="signup-email" className={labelClass}>
                        Email
                      </label>
                      <input
                        id="signup-email"
                        type="email"
                        required
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="alex@company.com"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="signup-password" className={labelClass}>
                      Password (min 8 characters)
                    </label>
                    <input
                      id="signup-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className={inputClass}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>{busy ? 'Creating account...' : 'Create Account'}</span>
                    {!busy && <ArrowRight className="w-4 h-4" />}
                  </button>
                </form>
              )}

              {tab === 'setup' && pendingAdmins.length > 0 && (
                <form onSubmit={handleClaimMaster} className="space-y-3.5">
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-semibold tracking-tight">
                      First-run Master Admin password setup
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Set the initial password for a designated Master Admin account. Once set,
                      this setup tab hides permanently.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="setup-username" className={labelClass}>
                      Designated Master Admin Account
                    </label>
                    <select
                      id="setup-username"
                      value={setupUsername}
                      onChange={(e) =>
                        setSetupUsername(e.target.value as 'zernyaj' | 'just_in')
                      }
                      className={inputClass}
                    >
                      {pendingAdmins.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="setup-name" className={labelClass}>
                        Display Name (optional)
                      </label>
                      <input
                        id="setup-name"
                        type="text"
                        value={setupDisplayName}
                        onChange={(e) => setSetupDisplayName(e.target.value)}
                        placeholder="Full name"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="setup-email" className={labelClass}>
                        Email (optional)
                      </label>
                      <input
                        id="setup-email"
                        type="email"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        placeholder="admin@domain.com"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="setup-password" className={labelClass}>
                        New Password (min 10)
                      </label>
                      <input
                        id="setup-password"
                        type="password"
                        required
                        minLength={10}
                        autoComplete="new-password"
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="Strong password"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="setup-confirm" className={labelClass}>
                        Confirm Password
                      </label>
                      <input
                        id="setup-confirm"
                        type="password"
                        required
                        minLength={10}
                        autoComplete="new-password"
                        value={setupConfirm}
                        onChange={(e) => setSetupConfirm(e.target.value)}
                        placeholder="Repeat password"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>{busy ? 'Saving password...' : 'Activate Master Admin'}</span>
                  </button>
                </form>
              )}

              <p className="text-[11px] text-zinc-500 dark:text-zinc-500 leading-relaxed pt-1">
                Sessions and records are scoped strictly to your authenticated account on
                PostgreSQL. Passwords are stored exclusively as salted scrypt hashes.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
