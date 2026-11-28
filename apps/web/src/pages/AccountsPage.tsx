/**
 * Account Master — the three masters the client grouped together in their mockup:
 * Salesperson, Doctor and Scheme.
 *
 * The tab lives in the URL (`?tab=doctor`) rather than in component state, so a reload or
 * a shared link lands on the same tab. A tab the user cannot see is dropped, and if that
 * leaves the requested one unavailable the first available tab is shown instead.
 */

import { useSearchParams } from 'react-router-dom';
import { Gift, UserRound, UserRoundCheck } from 'lucide-react';
import { can } from '@bpa/shared';
import { useAuth } from '../lib/auth-store';
import { SalespersonsPanel } from './masters/SalespersonsPanel';
import { DoctorsPanel } from './masters/DoctorsPanel';
import { SchemesPanel } from './masters/SchemesPanel';

type TabKey = 'salesperson' | 'doctor' | 'scheme';

export const AccountsPage = () => {
  const user = useAuth((s) => s.user)!;
  const [params, setParams] = useSearchParams();

  const tabs: Array<{ key: TabKey; label: string; icon: typeof UserRound }> = [
    ...(can(user.permissions, user.isSuperAdmin, 'salespersons:view')
      ? [{ key: 'salesperson' as const, label: 'Salesperson Group', icon: UserRoundCheck }]
      : []),
    ...(can(user.permissions, user.isSuperAdmin, 'doctors:view')
      ? [{ key: 'doctor' as const, label: 'Doctor Group', icon: UserRound }]
      : []),
    ...(can(user.permissions, user.isSuperAdmin, 'schemes:view')
      ? [{ key: 'scheme' as const, label: 'Scheme Master', icon: Gift }]
      : []),
  ];

  const requested = params.get('tab') as TabKey | null;
  const active = tabs.some((t) => t.key === requested) ? requested! : tabs[0]?.key;

  if (!active) {
    // Only reachable if someone holds `doctors:view` but the route guard let them in with
    // none of the three - worth saying rather than rendering an empty page.
    return (
      <div role="alert" className="alert alert-warning alert-soft">
        <span>You do not have access to any of the account masters.</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Account Master</h1>
        <p className="text-sm opacity-60">Salespersons, doctors and the schemes they can join</p>
      </div>

      <div role="tablist" className="tabs tabs-box w-fit">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              role="tab"
              type="button"
              aria-selected={active === t.key}
              // `replace`, so flicking between tabs does not fill the back button with
              // steps the agency has to press their way out of.
              onClick={() => setParams({ tab: t.key }, { replace: true })}
              className={`tab gap-1.5 ${active === t.key ? 'tab-active' : ''}`}
            >
              <Icon className="size-4" />
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          );
        })}
      </div>

      {active === 'salesperson' && <SalespersonsPanel />}
      {active === 'doctor' && <DoctorsPanel />}
      {active === 'scheme' && <SchemesPanel />}
    </div>
  );
};
