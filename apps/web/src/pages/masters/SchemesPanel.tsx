import { type FormEvent, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Scheme } from '@bpa/types';
import { can, formatDate, formatINR } from '@bpa/shared';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster } from '../../hooks/useMaster';
import { DataTable, type Column } from '../../components/DataTable';
import { MasterToolbar } from '../../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { FormAlert, TextField, TextareaField } from '../../components/FormField';

/** April to March of the current Indian financial year, as the default window. */
const defaultWindow = () => {
  const now = new Date();
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { startDate: `${startYear}-04-01`, endDate: `${startYear + 1}-03-31` };
};

const emptyForm = () => ({ name: '', targetAmount: '', details: '', ...defaultWindow() });

export const SchemesPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'schemes:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'schemes:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'schemes:delete');

  const m = useMaster<Scheme>({ resource: '/schemes', label: 'Scheme' });

  const [editing, setEditing] = useState<Scheme | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [removing, setRemoving] = useState<Scheme | null>(null);

  const mutation = editing ? m.update : m.create;
  const fields = fieldErrorsOf(mutation.error);

  /**
   * Editing the window or the target of a scheme doctors are already on re-scores every
   * one of them. Warned about here, before saving, rather than discovered afterwards when
   * somebody's progress bar has moved on its own.
   */
  const rescoreRisk =
    editing !== null &&
    (editing.joinedDoctorCount ?? 0) > 0 &&
    (form.startDate !== editing.startDate ||
      form.endDate !== editing.endDate ||
      Number(form.targetAmount) !== editing.targetAmount);

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm());
    mutation.reset();
    setFormOpen(true);
  };

  const openEdit = (row: Scheme) => {
    setEditing(row);
    setForm({
      name: row.name,
      targetAmount: String(row.targetAmount),
      details: row.details,
      startDate: row.startDate,
      endDate: row.endDate,
    });
    m.update.reset();
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...form, targetAmount: Number(form.targetAmount) };
    try {
      if (editing) await m.update.mutateAsync({ id: editing.id, body });
      else await m.create.mutateAsync(body);
      setFormOpen(false);
    } catch {
      /* field errors are rendered */
    }
  };

  const columns: Array<Column<Scheme>> = [
    {
      key: 'name',
      header: 'Scheme',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.name}</span>
            {!r.isActive && <span className="badge badge-xs badge-ghost">Inactive</span>}
          </div>
          <div className="text-xs opacity-60">
            {formatDate(r.startDate)} – {formatDate(r.endDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Target',
      align: 'right',
      numeric: true,
      render: (r) => <span className="font-medium">{formatINR(r.targetAmount)}</span>,
    },
    {
      key: 'details',
      header: 'What the doctor gets',
      hideBelow: 'lg',
      render: (r) => <p className="max-w-md text-xs opacity-70">{r.details}</p>,
    },
    {
      key: 'joined',
      header: 'Joined',
      align: 'center',
      numeric: true,
      render: (r) => <span className="badge badge-sm badge-soft">{r.joinedDoctorCount ?? 0}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          {mayUpdate && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="btn btn-ghost btn-xs btn-square"
              aria-label={`Edit ${r.name}`}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          {mayDelete && (
            <button
              type="button"
              onClick={() => setRemoving(r)}
              className="btn btn-ghost btn-xs btn-square text-error"
              aria-label={`Remove ${r.name}`}
            >
              <Trash2 className="size-3.5" />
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
          title="Scheme Master"
          subtitle="Every offer the agency runs, with its target and its period"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search scheme…"
          addLabel="Add scheme"
          onAdd={mayCreate ? openAdd : undefined}
        />
        <DataTable
          columns={columns}
          rows={m.rows}
          rowKey={(r) => r.id}
          isLoading={m.isLoading}
          error={m.error}
          searchTerm={m.debouncedSearch}
          emptyTitle="No schemes yet"
          emptyHint={mayCreate ? 'Create a scheme, then doctors can join it.' : undefined}
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add scheme'}
        description="Name, target, period and what the doctor gets"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="scheme-form"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending}
            >
              {mutation.isPending && <span className="loading loading-spinner loading-xs" />}
              {editing ? 'Save changes' : 'Save scheme'}
            </button>
          </>
        }
      >
        <form id="scheme-form" onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
          {mutation.isError && Object.keys(fields).length === 0 && (
            <div className="sm:col-span-2">
              <FormAlert tone="error">{messageOf(mutation.error)}</FormAlert>
            </div>
          )}

          {rescoreRisk && (
            <div className="sm:col-span-2">
              <FormAlert tone="warning">
                {editing?.joinedDoctorCount} doctor
                {editing?.joinedDoctorCount === 1 ? ' has' : 's have'} joined this scheme. Changing
                the target or the dates recalculates every one of their progress figures.
              </FormAlert>
            </div>
          )}

          <div className="sm:col-span-2">
            <TextField
              label="Scheme name"
              required
              autoFocus
              placeholder="e.g. Scheme 4 — Dubai Trip"
              value={form.name}
              error={fields.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <TextField
            label="Target amount (₹)"
            type="number"
            min={1000}
            step={500}
            required
            inputMode="numeric"
            placeholder="100000"
            hint="Net purchase, not MRP."
            value={form.targetAmount}
            error={fields.targetAmount}
            onChange={(e) => setForm({ ...form, targetAmount: e.target.value })}
          />

          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Starts"
              type="date"
              required
              value={form.startDate}
              error={fields.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
            <TextField
              label="Ends"
              type="date"
              required
              value={form.endDate}
              error={fields.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
            />
          </div>

          <div className="sm:col-span-2">
            <TextareaField
              label="What the doctor gets"
              required
              rows={3}
              placeholder="e.g. Achieve ₹1,00,000 net purchase and get a 3 nights / 4 days Goa trip with flight and stay."
              hint="This is the wording the doctor is shown and sent."
              value={form.details}
              error={fields.details}
              onChange={(e) => setForm({ ...form, details: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message={
          <>
            It will leave the scheme list and the join form.{' '}
            <strong>If any doctor has joined it, the agency will refuse this</strong> and ask you to
            mark it inactive instead, so their progress is not left pointing at nothing.
          </>
        }
        busy={m.remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await m.remove.mutateAsync(removing.id);
            setRemoving(null);
          } catch {
            /* the reason is shown as a toast */
          }
        }}
        onClose={() => setRemoving(null)}
      />
    </>
  );
};
