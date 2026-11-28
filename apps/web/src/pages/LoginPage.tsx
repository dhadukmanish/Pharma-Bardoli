import { type FormEvent, useState } from 'react';

import { ApiError } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { FormAlert, PasswordField, TextField } from '../components/FormField';
import { ThemeToggle } from '../components/ThemeToggle';
import { BrandMark } from '../components/BrandMark';
import { useBranding } from '../hooks/useBranding';

export const LoginPage = () => {
  const signIn = useAuth((s) => s.signIn);
  // Set when a session was cut short - a revoked role, a password changed elsewhere, a
  // refresh token replayed. Worth saying, because otherwise being thrown out looks like a
  // bug in the panel.
  const notice = useAuth((s) => s.notice);
  const branding = useBranding();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await signIn(email, password, rememberMe);
      // Nothing to navigate to: the router watches auth status and swaps the tree.
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else {
        setError('Something went wrong. Please try again.');
      }
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-base-200">
      <div className="flex justify-end p-4">
        <ThemeToggle />
      </div>

      <div className="flex flex-1 items-start justify-center px-4 pb-16 sm:items-center sm:pb-24">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center gap-3 text-center">
            {/* The agency's own mark, from Settings. This endpoint is public precisely so
                that it can be shown here, before anyone has signed in. */}
            <BrandMark name={branding.data?.name} logoUrl={branding.data?.logoUrl} size="lg" />
            <div>
              <h1 className="text-xl font-bold">{branding.data?.name ?? 'Pharma CRM'}</h1>
              <p className="text-sm opacity-60">
                {branding.data?.location ?? 'Scheme & Sales CRM'}
              </p>
            </div>
          </div>

          <div className="card card-border bg-base-100">
            <div className="card-body gap-4">
              <div>
                <h2 className="card-title text-base">Sign in</h2>
                <p className="text-xs opacity-60">Use the account the agency gave you.</p>
              </div>

              {notice && !error && <FormAlert tone="warning">{notice}</FormAlert>}
              {error && <FormAlert tone="error">{error}</FormAlert>}

              <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
                <TextField
                  label="Email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  // The first thing anyone does on this page is type here.
                  autoFocus
                  required
                  placeholder="you@bardolipharma.in"
                  value={email}
                  error={fields.email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <PasswordField
                  label="Password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  error={fields.password}
                  onChange={(e) => setPassword(e.target.value)}
                />

                <label className="flex cursor-pointer items-center gap-2 py-1">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-primary"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span className="text-sm">Keep me signed in on this device</span>
                </label>

                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={busy || !email || !password}
                >
                  {busy && <span className="loading loading-spinner loading-sm" />}
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

              <p className="text-center text-xs opacity-60">
                Forgotten your password? Ask the agency administrator to reset it.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
