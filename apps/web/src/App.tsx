/**
 * The gate. Which of three trees renders is decided entirely by auth status, not by the
 * URL - so there is no route a signed-out visitor can type their way into, and no moment
 * where a protected page renders while the session is still being checked.
 *
 * Phase 3 replaces `<AppShell>` with the real sidebar and the module routes.
 */

import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { Pill } from 'lucide-react';
import { useAuth } from './lib/auth-store';
import { LoginPage } from './pages/LoginPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { AppShell } from './shell/AppShell';

/**
 * While the refresh cookie is being checked. It is usually one quick request, so this is
 * deliberately plain - a skeleton of a layout nobody has seen yet would be worse than a
 * mark and a spinner.
 */
const Booting = () => (
  <div className="grid min-h-screen place-items-center bg-base-200">
    <div className="flex flex-col items-center gap-4">
      <span className="grid size-14 place-items-center rounded-box bg-primary text-primary-content">
        <Pill className="size-7" />
      </span>
      <span className="loading loading-spinner loading-md text-primary" />
      <span className="sr-only">Checking your session</span>
    </div>
  </div>
);

export const App = () => {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const restore = useAuth((s) => s.restore);

  useEffect(() => {
    void restore();
  }, [restore]);

  if (status === 'loading') return <Booting />;
  if (status === 'signed-out' || !user) return <LoginPage />;

  // Before anything else. The API refuses every other route until this is done, so
  // showing the panel would only mean showing a panel where nothing works.
  if (user.mustChangePassword) return <ChangePasswordPage />;

  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
};
