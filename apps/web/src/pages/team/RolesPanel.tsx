/**
 * The RBAC matrix — the screen the whole permission system exists for.
 *
 * One role at a time rather than every role against every permission at once: a 4×49 grid
 * is 196 checkboxes with no way to tell which column you are in by the time you reach the
 * bottom. Picking the role first turns it into one readable list, grouped by module, with
 * a row of actions each.
 */

import { type FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react';
import { can } from '@bpa/shared';
import { api } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf } from '../../hooks/useMaster';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { FormAlert, TextField, TextareaField } from '../../components/FormField';
import { toast } from '../../components/Toasts';

interface Role {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  userCount: number;
  permissionKeys: string[];
  bypassesChecks: boolean;
}

interface Catalog {
  modules: Array<{ module: string; permissions: Array<{ id: string; key: string; action: string }> }>;
  total: number;
  catalogSize: number;
}

/** `doctor_schemes` reads badly in a heading; the agency calls it this. */
const MODULE_LABEL: Record<string, string> = {
  dashboard: 'Dashboard',
  salespersons: 'Salespersons',
  doctors: 'Doctors',
  schemes: 'Schemes',
  doctor_schemes: 'Dr. Chosen Scheme',
  medicines: 'Medicines',
  sales: 'Sales & invoices',
  users: 'Team',
  roles: 'Roles',
  audit_logs: 'Audit trail',
  company_settings: 'Settings',
  whatsapp: 'WhatsApp',
};

const ACTION_LABEL: Record<string, string> = {
  view: 'View',
  create: 'Create',
  update: 'Edit',
  delete: 'Remove',
  export: 'Export',
  import: 'Import',
  approve: 'Approve',
  assign: 'Assign',
  manage: 'Manage',
};

export const RolesPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'roles:update');
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'roles:create');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'roles:delete');
  const qc = useQueryClient();

  const roles = useQuery({ queryKey: ['/roles'], queryFn: () => api.get<Role[]>('/roles') });
  const catalog = useQuery({
    queryKey: ['/roles/permissions'],
    queryFn: () => api.get<Catalog>('/roles/permissions'),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [newRole, setNewRole] = useState({ name: '', description: '' });
  const [removing, setRemoving] = useState<Role | null>(null);

  const selected = roles.data?.find((r) => r.id === selectedId) ?? roles.data?.[0] ?? null;

  // Reload the checkboxes whenever the chosen role changes or the list refetches.
  useEffect(() => {
    if (selected) setChecked(new Set(selected.permissionKeys));
  }, [selected?.id, selected?.permissionKeys.join(',')]);

  const save = useMutation({
    mutationFn: ({ id, keys }: { id: string; keys: string[] }) =>
      api.put<{ added: number; removed: number }>(`/roles/${id}/permissions`, {
        permissionKeys: keys,
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['/roles'] });
      void qc.invalidateQueries({ queryKey: ['/users/roles'] });
      toast.success(
        `Saved — ${res.added} added, ${res.removed} removed. It applies to everyone holding the role straight away.`,
      );
    },
    onError: (err) => toast.error(messageOf(err)),
  });

  const createRole = useMutation({
    mutationFn: (body: unknown) => api.post<Role>('/roles', body),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['/roles'] });
      setCreateOpen(false);
      setNewRole({ name: '', description: '' });
      setSelectedId(r.id);
      toast.success(`${r.name} created — now choose what it may do`);
    },
  });

  const removeRole = useMutation({
    mutationFn: (id: string) => api.delete<{ removed: true }>(`/roles/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['/roles'] });
      setRemoving(null);
      setSelectedId(null);
      toast.success('Role removed');
    },
    onError: (err) => toast.error(messageOf(err)),
  });

  const toggle = (key: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleModule = (keys: string[]) =>
    setChecked((prev) => {
      const next = new Set(prev);
      const allOn = keys.every((k) => next.has(k));
      keys.forEach((k) => (allOn ? next.delete(k) : next.add(k)));
      return next;
    });

  const dirty =
    selected &&
    (checked.size !== selected.permissionKeys.length ||
      selected.permissionKeys.some((k) => !checked.has(k)));

  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    void createRole.mutateAsync(newRole).catch(() => {});
  };

  if (roles.isPending || catalog.isPending) {
    return (
      <div className="card card-border bg-base-100">
        <div className="card-body gap-3">
          <div className="skeleton h-6 w-40" />
          <div className="skeleton h-32 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      {/* ------------------------------------------------------------- roles */}
      <div className="card card-border h-fit bg-base-100">
        <div className="flex items-center justify-between border-b border-base-300 p-4">
          <div>
            <h2 className="text-base font-bold">Roles</h2>
            <p className="text-xs opacity-60">Pick one to set what it may do</p>
          </div>
          {mayCreate && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn btn-ghost btn-sm btn-square"
              aria-label="Add a role"
            >
              <Plus className="size-4" />
            </button>
          )}
        </div>

        <ul className="menu w-full p-2">
          {roles.data?.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={selected?.id === r.id ? 'menu-active' : ''}
              >
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block text-xs opacity-60">
                    {r.bypassesChecks
                      ? 'bypasses every check'
                      : `${r.permissionKeys.length} permissions`}
                    {' · '}
                    {r.userCount} {r.userCount === 1 ? 'person' : 'people'}
                  </span>
                </span>
                {r.isSystem && <ShieldCheck className="size-3.5 shrink-0 opacity-40" />}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* ------------------------------------------------------------- matrix */}
      {selected && (
        <div className="card card-border bg-base-100">
          <div className="flex flex-col gap-3 border-b border-base-300 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-base font-bold">
                {selected.name}
                {selected.isSystem && (
                  <span className="badge badge-sm badge-ghost">Built in</span>
                )}
              </h2>
              <p className="text-xs opacity-60">
                {selected.description ??
                  `Held by ${selected.userCount} ${selected.userCount === 1 ? 'person' : 'people'}`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {mayDelete && !selected.isSystem && (
                <button
                  type="button"
                  onClick={() => setRemoving(selected)}
                  className="btn btn-ghost btn-sm text-error"
                >
                  <Trash2 className="size-4" />
                  Remove
                </button>
              )}
              {mayUpdate && !selected.bypassesChecks && (
                <button
                  type="button"
                  disabled={!dirty || save.isPending}
                  onClick={() => save.mutate({ id: selected.id, keys: [...checked] })}
                  className="btn btn-primary btn-sm"
                >
                  {save.isPending && <span className="loading loading-spinner loading-xs" />}
                  {dirty ? 'Save changes' : 'Saved'}
                </button>
              )}
            </div>
          </div>

          <div className="card-body gap-4">
            {selected.bypassesChecks ? (
              <div role="alert" className="alert alert-info alert-soft">
                <ShieldCheck className="size-5 shrink-0" />
                <span className="text-sm">
                  A super admin bypasses every permission check, so there is nothing to tick
                  here. That is deliberate — ticking boxes would be a second answer that could
                  drift from the real one.
                </span>
              </div>
            ) : (
              <>
                {user.roles.includes(selected.slug) && !user.isSuperAdmin && (
                  <div role="alert" className="alert alert-warning alert-soft">
                    <TriangleAlert className="size-5 shrink-0" />
                    <span className="text-sm">
                      This is your own role. You cannot remove your access to Team and Roles —
                      you would not be able to put it back.
                    </span>
                  </div>
                )}

                {catalog.data?.modules.map(({ module, permissions }) => {
                  const keys = permissions.map((p) => p.key);
                  const allOn = keys.every((k) => checked.has(k));
                  const someOn = keys.some((k) => checked.has(k));

                  return (
                    <div key={module} className="rounded-box border border-base-300">
                      <div className="flex items-center justify-between gap-2 border-b border-base-300 px-3 py-2">
                        <h3 className="text-sm font-semibold">
                          {MODULE_LABEL[module] ?? module}
                        </h3>
                        <button
                          type="button"
                          disabled={!mayUpdate}
                          onClick={() => toggleModule(keys)}
                          className="btn btn-ghost btn-xs"
                        >
                          {allOn ? 'Clear all' : someOn ? 'Select all' : 'Select all'}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2 p-3">
                        {permissions.map((p) => {
                          const on = checked.has(p.key);
                          return (
                            <label
                              key={p.key}
                              className={`flex cursor-pointer items-center gap-1.5 rounded-field border px-2.5 py-1.5 text-xs ${
                                on
                                  ? 'border-primary/30 bg-primary/10 font-medium text-primary'
                                  : 'border-base-300'
                              } ${mayUpdate ? '' : 'cursor-not-allowed opacity-60'}`}
                            >
                              <input
                                type="checkbox"
                                className="sr-only"
                                disabled={!mayUpdate}
                                checked={on}
                                onChange={() => toggle(p.key)}
                              />
                              {on ? (
                                <Check className="size-3.5" />
                              ) : (
                                <span className="size-3.5 rounded-sm border border-base-content/30" />
                              )}
                              {ACTION_LABEL[p.action] ?? p.action}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                <p className="text-xs opacity-60">
                  {checked.size} of {catalog.data?.total} permissions. Changes reach everyone
                  holding this role on their very next click — nobody has to sign in again.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- create */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add a role"
        description="Start with nothing ticked, then choose what it may do."
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="role-form"
              className="btn btn-primary btn-sm"
              disabled={createRole.isPending}
            >
              {createRole.isPending && <span className="loading loading-spinner loading-xs" />}
              Create role
            </button>
          </>
        }
      >
        <form id="role-form" onSubmit={onCreate} className="flex flex-col gap-3" noValidate>
          {createRole.isError && Object.keys(fieldErrorsOf(createRole.error)).length === 0 && (
            <FormAlert tone="error">{messageOf(createRole.error)}</FormAlert>
          )}
          <TextField
            label="Role name"
            required
            autoFocus
            placeholder="e.g. Billing Clerk"
            value={newRole.name}
            error={fieldErrorsOf(createRole.error).name}
            onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
          />
          <TextareaField
            label="What it is for"
            rows={2}
            placeholder="e.g. Enters sales but does not change the masters"
            value={newRole.description}
            error={fieldErrorsOf(createRole.error).description}
            onChange={(e) => setNewRole({ ...newRole, description: e.target.value })}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message="Nobody may be holding it. If anyone is, move them to another role first — the agency will tell you."
        busy={removeRole.isPending}
        onConfirm={() => removing && removeRole.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
};
