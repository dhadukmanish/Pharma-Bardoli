/**
 * The navigation, as data.
 *
 * The sidebar renders this list and the router builds its guarded routes from it, so a
 * new screen is added in one place. Each entry names the permission that reveals it -
 * typed as `PermissionKey`, so a typo or a module that no longer exists is a build error
 * rather than a menu item nobody can click.
 *
 * `icon` is a lucide-react name, resolved by the sidebar. Order is menu order.
 */

import type { PermissionKey } from '@bpa/types';

export interface AppModule {
  key: string;
  /** The label in the sidebar. Numbered to match the mockup the client signed off. */
  label: string;
  path: string;
  icon: string;
  permission: PermissionKey;
  /** Kept out of the sidebar but still a real guarded route. */
  hidden?: boolean;
  group: 'main' | 'admin';
}

export const APP_MODULES: AppModule[] = [
  {
    key: 'dashboard',
    label: '1. Dashboard',
    path: '/',
    icon: 'ChartPie',
    permission: 'dashboard:view',
    group: 'main',
  },
  {
    key: 'accounts',
    label: '2. Account Master',
    path: '/accounts',
    icon: 'Contact',
    permission: 'doctors:view',
    group: 'main',
  },
  {
    key: 'medicines',
    label: '3. Medicine Master',
    path: '/medicines',
    icon: 'Pill',
    permission: 'medicines:view',
    group: 'main',
  },
  {
    key: 'doctor-schemes',
    label: '4. Dr. Chosen Scheme',
    path: '/doctor-schemes',
    icon: 'Gift',
    permission: 'doctor_schemes:view',
    group: 'main',
  },
  {
    key: 'sales',
    label: '5. Sales Entry',
    path: '/sales',
    icon: 'ReceiptIndianRupee',
    permission: 'sales:view',
    group: 'main',
  },
  {
    key: 'team',
    label: 'Users & Roles',
    path: '/team',
    icon: 'Users',
    permission: 'users:view',
    group: 'admin',
  },
  {
    key: 'audit',
    label: 'Audit Trail',
    path: '/audit',
    icon: 'ScrollText',
    permission: 'audit_logs:view',
    group: 'admin',
  },
  {
    key: 'settings',
    label: 'Settings',
    path: '/settings',
    icon: 'Settings',
    permission: 'company_settings:view',
    group: 'admin',
  },
];

/**
 * A super admin bypasses the check entirely - the same rule the API middleware applies,
 * so the menu never shows something the server would then refuse.
 */
export const visibleModules = (
  permissions: readonly string[],
  isSuperAdmin: boolean,
): AppModule[] =>
  APP_MODULES.filter(
    (m) => !m.hidden && (isSuperAdmin || permissions.includes(m.permission)),
  );

export const can = (
  permissions: readonly string[],
  isSuperAdmin: boolean,
  permission: PermissionKey,
): boolean => isSuperAdmin || permissions.includes(permission);
