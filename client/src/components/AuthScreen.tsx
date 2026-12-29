import { useState, type FormEvent } from 'react';
import { CheckCheck, Lock } from 'lucide-react';
import { authApi } from '../api';
import type { AuthSession } from '../types';

interface Props {
  onAuthenticated: (session: AuthSession) => void;
  notice?: string;
}

type Mode = 'login' | 'register';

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
    <main className="auth-shell">
      <section aria-labelledby="auth-heading" className="auth-card">
        <div className="auth-brand">
          <span className="brand-icon">
            <CheckCheck size={19} strokeWidth={2.6} />
          </span>
          <span>
            taskflow<span className="brand-period">.</span>
          </span>
        </div>

        <span className="eyebrow">
          <Lock size={12} /> PRIVATE WORKSPACE
        </span>
        <h1 id="auth-heading">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="auth-subtitle">
          {mode === 'login'
            ? 'Sign in to see and manage your personal task list.'
            : 'Start your own private TaskFlow workspace in seconds.'}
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
      </section>
    </main>
  );
}
