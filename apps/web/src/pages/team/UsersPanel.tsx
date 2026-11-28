import { type FormEvent, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LockOpen, Pencil, UserCheck, UserX } from 'lucide-react';
import { can, formatDate, formatMobile } from '@bpa/shared';
import { api } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster, useOptions } from '../../hooks/useMaster';
import { DataTable, type Column } from '../../components/DataTable';
import { MasterToolbar } from '../../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { FormAlert, PasswordField, SelectField, TextField } from '../../components/FormField';
import { toast } from '../../components/Toasts';

interface TeamUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  designation: string | null;
  employeeCode: string | null;
  status: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  isSelf: boolean;
  isLockedOut: boolean;
  lastLoginAt: string | null;
  roles: Array<{ id: string; name: string; slug: string; isSystem: boolean }>;
  salesperson: { id: string; name: string; zone: string } | null;
}

interface RoleOption {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  userCount: number;
  permissionCount: number;
}

interface SalespersonOption {
  id: string;
  name: string;
  zone: string;
}

const EMPTY = {
  fullName: '',
  email: '',
  mobile: '',
  designation: '',
  employeeCode: '',
  password: '',
  roleIds: [] as string[],
  salespersonId: '',
};

export const UsersPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'users:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'users:update');
  const mayDeactivate = can(user.permissions, user.isSuperAdmin, 'users:delete');
  const qc = useQueryClient();

  const [includeInactive, setIncludeInactive] = useState(false);
  const m = useMaster<TeamUser>({
    resource: '/users',
    label: 'Account',
    params: includeInactive ? { includeInactive: 'true' } : undefined,
  });

  const roles = useOptions<RoleOption>('/users/roles');
  const salespersons = useOptions<SalespersonOption>('/salespersons');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TeamUser | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [deactivating, setDeactivating] = useState<TeamUser | null>(null);
  const [resetting, setResetting] = useState<TeamUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const mutation = editing ? m.update : m.create;
  const fields = fieldErrorsOf(mutation.error);

  const refresh = () => void qc.invalidateQueries({ queryKey: ['/users'] });

  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      api.post<TeamUser>(`/users/${id}/${active ? 'activate' : 'deactivate'}`),
    onSuccess: (u) => {
      refresh();
      setDeactivating(null);
      toast.success(u.isActive ? `${u.fullName} can sign in again` : `${u.fullName} deactivated`);
    },
    onError: (err) => toast.error(messageOf(err)),
  });

  const resetPassword = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.post<{ reset: true }>(`/users/${id}/reset-password`, { password }),
    onSuccess: () => {
      refresh();
      setResetting(null);
      setNewPassword('');
      // Deliberately does not repeat the password - whoever typed it has it.
      toast.success('Password set. They must change it when they next sign in.');
    },
  });

  const unlock = useMutation({
    mutationFn: (id: string) => api.post<{ unlocked: true }>(`/users/${id}/unlock`),
    onSuccess: () => {
      refresh();
      toast.success('Sign-in lockout cleared');
    },
    onError: (err) => toast.error(messageOf(err)),
  });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY);
    mutation.reset();
    setFormOpen(true);
  };

  const openEdit = (row: TeamUser) => {
    setEditing(row);
    setForm({
      fullName: row.fullName,
      email: row.email,
      mobile: row.mobile ?? '',
      designation: row.designation ?? '',
      employeeCode: row.employeeCode ?? '',
      password: '',
      roleIds: row.roles.map((r) => r.id),
      salespersonId: row.salesperson?.id ?? '',
    });
    m.update.reset();
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const base = {
      fullName: form.fullName,
      mobile: form.mobile || undefined,
      designation: form.designation || undefined,
      employeeCode: form.employeeCode || undefined,
      roleIds: form.roleIds,
      salespersonId: form.salespersonId || null,
    };
    try {
      if (editing) await m.update.mutateAsync({ id: editing.id, body: base });
      else await m.create.mutateAsync({ ...base, email: form.email, password: form.password });
      setFormOpen(false);
    } catch {
      /* field errors are rendered */
    }
  };

  const toggleRole = (id: string) =>
    setForm((f) => ({
      ...f,
      roleIds: f.roleIds.includes(id) ? f.roleIds.filter((r) => r !== id) : [...f.roleIds, id],
    }));

  const columns: Array<Column<TeamUser>> = [
    {
      key: 'person',
      header: 'Person',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.fullName}</span>
            {r.isSelf && <span className="badge badge-xs badge-primary badge-soft">You</span>}
            {r.isSuperAdmin && <span className="badge badge-xs badge-soft">Super admin</span>}
          </div>
          <div className="truncate text-xs opacity-60">{r.email}</div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      hideBelow: 'sm',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.roles.map((role) => (
            <span key={role.id} className="badge badge-sm badge-ghost">
              {role.name}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'mr',
      header: 'Linked MR',
      hideBelow: 'lg',
      render: (r) =>
        r.salesperson ? (
          <div className="text-xs">
            <div>{r.salesperson.name}</div>
            <div className="opacity-60">{r.salesperson.zone}</div>
          </div>
        ) : (
          <span className="text-xs opacity-40">—</span>
        ),
    },
    {
      key: 'contact',
      header: 'Mobile',
      hideBelow: 'lg',
      numeric: true,
      render: (r) => <span className="text-xs">{r.mobile ? formatMobile(r.mobile) : '—'}</span>,
    },
    {
      key: 'state',
      header: 'Status',
      align: 'center',
      render: (r) => (
        <div className="flex flex-col items-center gap-0.5">
          {!r.isActive ? (
            <span className="badge badge-sm badge-ghost">Deactivated</span>
          ) : r.isLockedOut ? (
            <span className="badge badge-sm badge-warning badge-soft">Locked out</span>
          ) : r.mustChangePassword ? (
            <span className="badge badge-sm badge-info badge-soft">New password due</span>
          ) : (
            <span className="badge badge-sm badge-success badge-soft">Active</span>
          )}
          <span className="text-2xs opacity-50">
            {r.lastLoginAt ? formatDate(r.lastLoginAt) : 'never signed in'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          {r.isLockedOut && mayUpdate && (
            <button
              type="button"
              onClick={() => unlock.mutate(r.id)}
              className="btn btn-ghost btn-xs btn-square"
              aria-label={`Clear ${r.fullName}'s lockout`}
              title="Clear the sign-in lockout"
            >
              <LockOpen className="size-3.5" />
            </button>
          )}
          {mayUpdate && (
            <>
              <button
                type="button"
                onClick={() => setResetting(r)}
                className="btn btn-ghost btn-xs btn-square"
                aria-label={`Set a new password for ${r.fullName}`}
                title="Set a new password"
              >
                <KeyRound className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openEdit(r)}
                className="btn btn-ghost btn-xs btn-square"
                aria-label={`Edit ${r.fullName}`}
              >
                <Pencil className="size-3.5" />
              </button>
            </>
          )}
          {/* Not offered for yourself - the server refuses it, and a button that always
              fails is worse than no button. */}
          {mayDeactivate && !r.isSelf && (
            <button
              type="button"
              onClick={() =>
                r.isActive ? setDeactivating(r) : setActive.mutate({ id: r.id, active: true })
              }
              className={`btn btn-ghost btn-xs btn-square ${r.isActive ? 'text-error' : 'text-success'}`}
              aria-label={r.isActive ? `Deactivate ${r.fullName}` : `Reactivate ${r.fullName}`}
            >
              {r.isActive ? <UserX className="size-3.5" /> : <UserCheck className="size-3.5" />}
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="card card-border bg-base-100">
        <MasterToolbar
          title="Team"
          subtitle="Who can sign in, and what they may do"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search name or email…"
          addLabel="Add person"
          onAdd={mayCreate ? openAdd : undefined}
          extra={
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="checkbox checkbox-xs"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              Show deactivated
            </label>
          }
        />
        <DataTable
          columns={columns}
          rows={m.rows}
          rowKey={(r) => r.id}
          isLoading={m.isLoading}
          error={m.error}
          searchTerm={m.debouncedSearch}
          emptyTitle="Nobody here yet"
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      {/* ------------------------------------------------------------- form */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.fullName}` : 'Add someone to the team'}
        description={
          editing
            ? 'The email is the login and cannot be changed here.'
            : 'They will be asked to set their own password the first time they sign in.'
        }
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="user-form"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending || form.roleIds.length === 0}
            >
              {mutation.isPending && <span className="loading loading-spinner loading-xs" />}
              {editing ? 'Save changes' : 'Create account'}
            </button>
          </>
        }
      >
        <form id="user-form" onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
          {mutation.isError && Object.keys(fields).length === 0 && (
            <div className="sm:col-span-2">
              <FormAlert tone="error">{messageOf(mutation.error)}</FormAlert>
            </div>
          )}

          <TextField
            label="Full name"
            required
            autoFocus
            value={form.fullName}
            error={fields.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
          <TextField
            label="Email"
            type="email"
            required
            disabled={Boolean(editing)}
            hint={editing ? 'Deactivate and create a new account to change this.' : undefined}
            value={form.email}
            error={fields.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />

          <TextField
            label="Mobile"
            type="tel"
            inputMode="numeric"
            value={form.mobile}
            error={fields.mobile}
            onChange={(e) => setForm({ ...form, mobile: e.target.value })}
          />
          <TextField
            label="Designation"
            placeholder="e.g. Medical Representative"
            value={form.designation}
            error={fields.designation}
            onChange={(e) => setForm({ ...form, designation: e.target.value })}
          />

          {!editing && (
            <div className="sm:col-span-2">
              <PasswordField
                label="One-time password"
                required
                name="bpa-new-user-password"
                autoComplete="new-password"
                hint="Tell them this. They must replace it the first time they sign in, so it is a way in rather than their password."
                value={form.password}
                error={fields.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
          )}

          <div className="sm:col-span-2">
            <span className="label">
              <span className="text-sm font-medium">
                Roles<span className="ml-0.5 text-error">*</span>
              </span>
            </span>
            <div className="grid gap-2 sm:grid-cols-2">
              {(roles.data ?? []).map((role) => (
                <label
                  key={role.id}
                  className="flex cursor-pointer items-start gap-2 rounded-box border border-base-300 p-2.5"
                >
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-primary mt-0.5"
                    checked={form.roleIds.includes(role.id)}
                    onChange={() => toggleRole(role.id)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{role.name}</span>
                    <span className="block text-xs opacity-60">
                      {role.permissionCount} permissions
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {fields.roleIds && (
              <p className="mt-1 text-xs font-medium text-error">{fields.roleIds}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <SelectField
              label="Link to a salesperson"
              placeholder="Not a field executive"
              hint="Linking an account to an MR is what limits them to their own doctors and sales."
              options={[
                { value: '', label: 'Not a field executive' },
                ...(salespersons.data ?? []).map((s) => ({
                  value: s.id,
                  label: `${s.name} — ${s.zone}`,
                })),
              ]}
              value={form.salespersonId}
              error={fields.salespersonId}
              onChange={(e) => setForm({ ...form, salespersonId: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* ------------------------------------------------------------- reset */}
      <Modal
        open={Boolean(resetting)}
        onClose={() => {
          setResetting(null);
          setNewPassword('');
        }}
        title={`Set a new password for ${resetting?.fullName ?? ''}`}
        description="There is no email on this system, so you tell them the password yourself."
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setResetting(null);
                setNewPassword('');
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={newPassword.length < 10 || resetPassword.isPending}
              onClick={() =>
                resetting && resetPassword.mutate({ id: resetting.id, password: newPassword })
              }
            >
              {resetPassword.isPending && <span className="loading loading-spinner loading-xs" />}
              Set password
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <FormAlert tone="warning">
            This signs them out of every device immediately, and they must choose their own
            password the next time they sign in.
          </FormAlert>
          <PasswordField
            label="One-time password"
            required
            name="bpa-reset-password"
            autoComplete="new-password"
            hint="At least 10 characters."
            value={newPassword}
            error={fieldErrorsOf(resetPassword.error).password}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>
      </Modal>

      {/* ------------------------------------------------------------- deactivate */}
      <ConfirmDialog
        open={Boolean(deactivating)}
        title={`Deactivate ${deactivating?.fullName ?? ''}?`}
        confirmLabel="Deactivate"
        message={
          <div className="space-y-2">
            <p>
              They are signed out everywhere straight away and cannot sign in again until
              somebody reactivates them.
            </p>
            <p className="opacity-70">
              The account is kept, not deleted — everything they entered and every audit row
              they caused still points at it.
            </p>
          </div>
        }
        busy={setActive.isPending}
        onConfirm={() => deactivating && setActive.mutate({ id: deactivating.id, active: false })}
        onClose={() => setDeactivating(null)}
      />
    </>
  );
};
