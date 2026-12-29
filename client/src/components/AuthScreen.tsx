import { useState, type FormEvent } from 'react';
import { CheckCheck, Lock, ShieldCheck } from 'lucide-react';
import { authApi } from '../api';
import type { AuthSession } from '../types';

interface Props {
  onAuthenticated: (session: AuthSession) => void;
  notice?: string;
}

type Mode = 'login' | 'register';

function WelcomeArt() {
  return (
    <div aria-hidden="true" className="welcome-art">
      <div className="art-glow art-glow-blue" />
      <div className="art-glow art-glow-violet" />
      <svg className="art-svg" viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="tfRingGrad" x1="60" y1="20" x2="360" y2="240" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#6366F1" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id="tfCardGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1E3566" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#0B1633" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id="tfAccentGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
        </defs>

        <circle cx="210" cy="130" r="112" stroke="url(#tfRingGrad)" strokeWidth="1.2" strokeDasharray="6 8" />
        <circle cx="210" cy="130" r="78" stroke="#60A5FA" strokeOpacity="0.14" strokeWidth="1" />

        {/* Back layered card */}
        <g transform="translate(54 34) rotate(-5 110 40)">
          <rect width="208" height="72" rx="14" fill="url(#tfCardGrad)" stroke="#93C5FD" strokeOpacity="0.18" />
          <circle cx="28" cy="36" r="10" fill="#10B981" fillOpacity="0.2" stroke="#34D399" strokeOpacity="0.6" strokeWidth="1.5" />
          <path d="M23.5 36L26.8 39.2L32.8 32.8" stroke="#6EE7B7" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="52" y="25" width="98" height="8" rx="4" fill="#E2E8F0" fillOpacity="0.65" />
          <rect x="52" y="42" width="66" height="6" rx="3" fill="#94A3B8" fillOpacity="0.35" />
        </g>

        {/* Main center card */}
        <g transform="translate(88 94)">
          <rect width="248" height="88" rx="16" fill="url(#tfCardGrad)" stroke="#93C5FD" strokeOpacity="0.28" strokeWidth="1.2" />
          <rect x="18" y="20" width="28" height="28" rx="9" fill="url(#tfAccentGrad)" />
          <path d="M26 34.5L30.2 38.6L38.2 30.2" stroke="#F8FAFC" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="60" y="23" width="128" height="9" rx="4.5" fill="#F1F5FF" fillOpacity="0.88" />
          <rect x="60" y="40" width="92" height="6" rx="3" fill="#A8B7D6" fillOpacity="0.5" />
          <rect x="18" y="64" width="212" height="6" rx="3" fill="#1E293B" />
          <rect x="18" y="64" width="144" height="6" rx="3" fill="url(#tfAccentGrad)" />
        </g>

        {/* Bottom accent card */}
        <g transform="translate(154 166) rotate(4 90 30)">
          <rect width="194" height="60" rx="13" fill="url(#tfCardGrad)" stroke="#F59E0B" strokeOpacity="0.28" />
          <circle cx="24" cy="30" r="6" fill="#F59E0B" />
          <rect x="42" y="21" width="90" height="7" rx="3.5" fill="#F1F5FF" fillOpacity="0.72" />
          <rect x="42" y="35" width="54" height="5" rx="2.5" fill="#FCD34D" fillOpacity="0.55" />
        </g>

        {/* Subtle glowing nodes */}
        <circle cx="102" cy="212" r="4" fill="#3B82F6" fillOpacity="0.8" />
        <circle cx="332" cy="64" r="3.5" fill="#10B981" fillOpacity="0.8" />
        <circle cx="356" cy="146" r="2.5" fill="#F43F5E" fillOpacity="0.75" />
      </svg>
    </div>
  );
}

export function AuthScreen({ onAuthenticated, notice }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const session =
        mode === 'register'
          ? await authApi.register({ name: name.trim(), email: trimmedEmail, password })
          : await authApi.login({ email: trimmedEmail, password });
      onAuthenticated(session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-split-shell">
      <section aria-label="About TaskFlow" className="auth-welcome-panel">
        <div className="auth-welcome-inner">
          <div className="brand auth-brand">
            <span className="brand-icon">
              <CheckCheck size={20} strokeWidth={2.5} />
            </span>
            <span>
              taskflow<span className="brand-period">.</span>
            </span>
          </div>

          <div className="auth-welcome-copy">
            <span className="eyebrow">
              <ShieldCheck size={13} /> PERSONAL TASK WORKSPACE
            </span>
            <h1 className="welcome-hero-title">Focus on what matters next.</h1>
            <p className="welcome-hero-subtitle">
              A calm, private place to organize priorities, track progress, and finish the day with clarity.
            </p>
          </div>

          <WelcomeArt />
        </div>
      </section>

      <section aria-labelledby="auth-heading" className="auth-form-panel">
        <div className="auth-card">
          <span className="eyebrow">
            <Lock size={12} /> {mode === 'login' ? 'SIGN IN' : 'GET STARTED'}
          </span>
          <h2 id="auth-heading">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="auth-subtitle">
            {mode === 'login'
              ? 'Sign in to open your private TaskFlow workspace.'
              : 'Create an account to start tracking your tasks.'}
          </p>

          <div aria-label="Authentication mode" className="auth-tabs" role="tablist">
            <button
              aria-selected={mode === 'login'}
              className={`auth-tab${mode === 'login' ? ' active' : ''}`}
              disabled={busy}
              onClick={() => switchMode('login')}
              role="tab"
              type="button"
            >
              Sign in
            </button>
            <button
              aria-selected={mode === 'register'}
              className={`auth-tab${mode === 'register' ? ' active' : ''}`}
              disabled={busy}
              onClick={() => switchMode('register')}
              role="tab"
              type="button"
            >
              Create account
            </button>
          </div>

          {notice && !error && (
            <p className="auth-notice" role="status">
              {notice}
            </p>
          )}

          <form onSubmit={(event) => void submit(event)}>
            {mode === 'register' && (
              <>
                <label className="field-label" htmlFor="auth-name">
                  Name <span className="optional">OPTIONAL</span>
                </label>
                <input
                  autoComplete="name"
                  className="form-input"
                  id="auth-name"
                  maxLength={100}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  value={name}
                />
              </>
            )}

            <label className={`field-label${mode === 'register' ? ' spaced' : ''}`} htmlFor="auth-email">
              Email<span className="required"> *</span>
            </label>
            <input
              autoComplete="email"
              autoFocus
              className="form-input"
              id="auth-email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              type="email"
              value={email}
            />

            <label className="field-label spaced" htmlFor="auth-password">
              Password<span className="required"> *</span>
            </label>
            <input
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              className="form-input"
              id="auth-password"
              maxLength={128}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
              type="password"
              value={password}
            />

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <button className="btn-primary auth-submit" disabled={busy} type="submit">
              {busy
                ? mode === 'register'
                  ? 'Creating account…'
                  : 'Signing in…'
                : mode === 'register'
                  ? 'Create account'
                  : 'Sign in'}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
