/**
 * Users & Roles. Two tabs over one idea: who can sign in, and what each role may do.
 * The tab lives in the URL, like Account Master and Settings.
 */

import { useSearchParams } from 'react-router-dom';
import { ShieldCheck, Users } from 'lucide-react';
import { can } from '@bpa/shared';
import { useAuth } from '../lib/auth-store';
import { UsersPanel } from './team/UsersPanel';
import { RolesPanel } from './team/RolesPanel';

type TabKey = 'people' | 'roles';

export const TeamPage = () => {
  const user = useAuth((s) => s.user)!;
  const [params, setParams] = useSearchParams();

  const tabs: Array<{ key: TabKey; label: string; icon: typeof Users }> = [
    { key: 'people', label: 'People', icon: Users },
    ...(can(user.permissions, user.isSuperAdmin, 'roles:view')
      ? [{ key: 'roles' as const, label: 'Roles & permissions', icon: ShieldCheck }]
      : []),
  ];

  const requested = params.get('tab') as TabKey | null;
  const active = tabs.some((t) => t.key === requested) ? requested! : 'people';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Users &amp; Roles</h1>
        <p className="text-sm opacity-60">
          Who can sign in, and what each of them may do. A salesperson linked to an MR sees
          only their own doctors and sales.
        </p>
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
              onClick={() => setParams({ tab: t.key }, { replace: true })}
              className={`tab gap-1.5 ${active === t.key ? 'tab-active' : ''}`}
            >
              <Icon className="size-4" />
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          );
        })}
      </div>

      {active === 'people' && <UsersPanel />}
      {active === 'roles' && <RolesPanel />}
    </div>
  );
};
