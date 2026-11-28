/**
 * The signed-in layout: a drawer sidebar that is permanent from `lg` up and slides over on
 * a phone, a topbar, and the module routes.
 *
 * The sidebar is built from `APP_MODULES` in @bpa/shared and filtered by the signed-in
 * user's permissions, so a salesperson never sees a Settings link the API would refuse
 * them. The routes are built from the same list, which is what keeps the menu and the
 * router from drifting apart.
 */

import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  ChartPie,
  Contact,
  Gift,
  LogOut,
  Menu,
  Pill,
  ReceiptIndianRupee,
  ScrollText,
  Settings,
  Users,
} from 'lucide-react';
import { APP_MODULES, initialsOf, visibleModules } from '@bpa/shared';
import { useAuth } from '../lib/auth-store';
import { ThemeToggle } from '../components/ThemeToggle';
import { ToastHost } from '../components/Toasts';
import { BrandMark } from '../components/BrandMark';
import { useBranding } from '../hooks/useBranding';
import { AccountsPage } from '../pages/AccountsPage';
import { MedicinesPage } from '../pages/MedicinesPage';
import { DoctorSchemesPage } from '../pages/DoctorSchemesPage';
import { SalesPage } from '../pages/SalesPage';
import { SettingsPage } from '../pages/SettingsPage';
import { DashboardPage } from '../pages/DashboardPage';
import { TeamPage } from '../pages/TeamPage';

const DRAWER_ID = 'bpa-drawer';

/** Named explicitly rather than looked up dynamically, so an unknown name is a build error. */
const ICONS: Record<string, typeof ChartPie> = {
  ChartPie,
  Contact,
  Pill,
  Gift,
  ReceiptIndianRupee,
  Users,
  ScrollText,
  Settings,
};

/** Closes the drawer after a tap on a phone, where it is an overlay. */
const closeDrawer = () => {
  const toggle = document.getElementById(DRAWER_ID);
  if (toggle instanceof HTMLInputElement) toggle.checked = false;
};

const Placeholder = ({ title }: { title: string }) => (
  <div className="card card-border bg-base-100">
    <div className="card-body">
      <h2 className="card-title text-base">{title}</h2>
      <p className="text-sm opacity-70">This module is built in a later phase.</p>
    </div>
  </div>
);

/** The screens that exist. Anything not listed here still renders a placeholder. */
const SCREENS: Record<string, () => JSX.Element> = {
  dashboard: DashboardPage,
  accounts: AccountsPage,
  medicines: MedicinesPage,
  'doctor-schemes': DoctorSchemesPage,
  sales: SalesPage,
  settings: SettingsPage,
  team: TeamPage,
};

export const AppShell = () => {
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const branding = useBranding();
  if (!user) return null;

  const modules = visibleModules(user.permissions, user.isSuperAdmin);
  const main = modules.filter((m) => m.group === 'main');
  const admin = modules.filter((m) => m.group === 'admin');

  const navItem = (key: string, label: string, path: string, icon: string) => {
    const Icon = ICONS[icon] ?? ChartPie;
    return (
      <li key={key}>
        <NavLink
          to={path}
          end={path === '/'}
          onClick={closeDrawer}
          className={({ isActive }) => (isActive ? 'menu-active font-semibold' : '')}
        >
          <Icon className="size-4 shrink-0" />
          <span>{label}</span>
        </NavLink>
      </li>
    );
  };

  return (
    <div className="drawer lg:drawer-open">
      <input id={DRAWER_ID} type="checkbox" className="drawer-toggle" />

      <div className="drawer-content flex min-h-screen flex-col bg-base-200">
        <header className="navbar sticky top-0 z-20 gap-2 border-b border-base-300 bg-base-100 px-3">
          <label
            htmlFor={DRAWER_ID}
            className="btn btn-ghost btn-sm btn-square drawer-button lg:hidden"
            aria-label="Open the menu"
          >
            <Menu className="size-5" />
          </label>

          <div className="flex-1" />

          <ThemeToggle />

          <div className="dropdown dropdown-end">
            <button type="button" className="btn btn-ghost gap-2 px-2" aria-haspopup="menu">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-content">
                {initialsOf(user.fullName)}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block text-sm font-medium leading-tight">{user.fullName}</span>
                <span className="block text-xs opacity-60">
                  {user.designation ?? user.roles.join(', ')}
                </span>
              </span>
            </button>

            <ul className="menu dropdown-content z-30 mt-2 w-60 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg">
              <li className="menu-title">
                <span className="truncate">{user.email}</span>
              </li>
              <li>
                <button type="button" onClick={() => void signOut()}>
                  <LogOut className="size-4" />
                  Sign out
                </button>
              </li>
            </ul>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <Routes>
            {APP_MODULES.map((m) => {
              const allowed = modules.some((v) => v.key === m.key);
              const Screen = SCREENS[m.key];
              return (
                <Route
                  key={m.key}
                  path={m.path}
                  // A URL typed by hand must be refused the same way the menu hides it.
                  // The API would refuse it too; this stops an empty screen looking broken.
                  element={
                    !allowed ? (
                      <Navigate to="/" replace />
                    ) : Screen ? (
                      <Screen />
                    ) : (
                      <Placeholder title={m.label} />
                    )
                  }
                />
              );
            })}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <ToastHost />
      </div>

      <div className="drawer-side z-30">
        <label htmlFor={DRAWER_ID} aria-label="Close the menu" className="drawer-overlay" />

        <aside className="flex min-h-full w-64 flex-col border-r border-base-300 bg-base-100">
          <div className="flex items-center gap-3 border-b border-base-300 p-4">
            {/* Name and logo come from Settings - nothing about the brand is hardcoded. */}
            <BrandMark name={branding.data?.name} logoUrl={branding.data?.logoUrl} />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight">
                {branding.data?.name ?? 'Loading…'}
              </h1>
              <p className="truncate text-xs opacity-60">
                {branding.data?.location ?? 'Scheme & Sales CRM'}
              </p>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto py-2">
            <ul className="menu w-full gap-0.5 px-2">
              <li className="menu-title text-xs">Main Menu</li>
              {main.map((m) => navItem(m.key, m.label, m.path, m.icon))}

              {admin.length > 0 && (
                <>
                  <li className="menu-title mt-2 text-xs">Administration</li>
                  {admin.map((m) => navItem(m.key, m.label, m.path, m.icon))}
                </>
              )}
            </ul>
          </nav>

          <div className="border-t border-base-300 p-3">
            <div className="rounded-box bg-base-200 p-3">
              <p className="text-xs font-semibold">Signed in as</p>
              <p className="truncate text-xs opacity-70">{user.email}</p>
              <p className="mt-1 text-xs opacity-60">
                {user.isSuperAdmin ? 'Super admin' : user.roles.join(', ')}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
