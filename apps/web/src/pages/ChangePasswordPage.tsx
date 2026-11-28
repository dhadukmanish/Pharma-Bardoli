import { type FormEvent, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { ApiError, api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { FormAlert, PasswordField } from '../components/FormField';
import { ThemeToggle } from '../components/ThemeToggle';

/**
 * Shown when `mustChangePassword` is set, which is how every account starts: the seeded
 * admin's first password comes from a file on disk, and an account an administrator
 * creates gets a password they typed and therefore know.
 *
 * There is no way past it, and the control is on the server, not here: every route except
 * this one hangs off the `secure` router in server.ts, which applies
 * `blockUntilPasswordChanged`. Showing this page instead of the panel is the courtesy.
 */
export const ChangePasswordPage = () => {
  const user = useAuth((s) => s.user);
  const endSession = useAuth((s) => s.endSession);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword, confirmPassword });
      /**
       * The server revoked every token for this user, including the one this page is
       * holding - that is the point of changing a password. So sign in again, rather than
       * leaving the panel to discover it is dead on its next request.
       */
      endSession('Your password has been changed. Please sign in with the new one.');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else {
        setError('Something went wrong. Please try again.');
      }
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
            <span className="grid size-14 place-items-center rounded-box bg-warning text-warning-content">
              <KeyRound className="size-7" />
            </span>
            <div>
              <h1 className="text-xl font-bold">Set a new password</h1>
              <p className="text-sm opacity-60">
                {user ? user.email : 'Your account'} is using a temporary password.
              </p>
            </div>
          </div>

          <div className="card card-border bg-base-100">
            <div className="card-body gap-4">
              <FormAlert tone="warning">
                The password you were given is known to whoever set the account up. Choose one
                only you know before going on.
              </FormAlert>

              {error && <FormAlert tone="error">{error}</FormAlert>}

              <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
                <PasswordField
                  label="Current password"
                  autoComplete="current-password"
                  required
                  autoFocus
                  value={currentPassword}
                  error={fields.currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />

                <PasswordField
                  label="New password"
                  autoComplete="new-password"
                  required
                  hint="At least 10 characters. A short phrase you will remember beats a short password."
                  value={newPassword}
                  error={fields.newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />

                <PasswordField
                  label="New password again"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  error={fields.confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />

                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={busy || !currentPassword || !newPassword || !confirmPassword}
                >
                  {busy && <span className="loading loading-spinner loading-sm" />}
                  {busy ? 'Saving…' : 'Save and sign in again'}
                </button>
              </form>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void useAuth.getState().signOut()}
              >
                Sign out instead
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
