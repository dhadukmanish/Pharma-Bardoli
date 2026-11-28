import { type FormEvent, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Salesperson } from '@bpa/types';
import { can, formatMobile } from '@bpa/shared';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster } from '../../hooks/useMaster';
import { DataTable, type Column } from '../../components/DataTable';
import { MasterToolbar } from '../../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { FormAlert, TextField } from '../../components/FormField';

const EMPTY = { name: '', mobile: '', zone: '' };

export const SalespersonsPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'salespersons:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'salespersons:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'salespersons:delete');

  const m = useMaster<Salesperson>({ resource: '/salespersons', label: 'Salesperson' });

  const [editing, setEditing] = useState<Salesperson | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState<Salesperson | null>(null);

  const mutation = editing ? m.update : m.create;
  const fields = fieldErrorsOf(mutation.error);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY);
    mutation.reset();
    setFormOpen(true);
  };

  const openEdit = (row: Salesperson) => {
    setEditing(row);
    setForm({ name: row.name, mobile: row.mobile, zone: row.zone });
    m.update.reset();
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editing) await m.update.mutateAsync({ id: editing.id, body: form });
      else await m.create.mutateAsync(form);
      setFormOpen(false);
    } catch {
      // Stays open with the field errors shown - closing would throw away what was typed.
    }
  };

  const columns: Array<Column<Salesperson>> = [
    {
      key: 'name',
      header: 'Salesperson',
      render: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          {!r.isActive && <span className="badge badge-xs badge-ghost">Inactive</span>}
        </div>
      ),
    },
    { key: 'zone', header: 'Territory / Zone', hideBelow: 'sm', render: (r) => r.zone },
    {
      key: 'mobile',
      header: 'Mobile',
      hideBelow: 'md',
      numeric: true,
      render: (r) => formatMobile(r.mobile),
    },
    {
      key: 'doctors',
      header: 'Doctors',
      align: 'center',
      numeric: true,
      render: (r) => <span className="badge badge-sm badge-soft">{r.doctorCount ?? 0}</span>,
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
          title="Salesperson Group"
          subtitle="Medical representatives and the doctors assigned to each"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search name, zone or mobile…"
          addLabel="Add salesperson"
          onAdd={mayCreate ? openAdd : undefined}
        />
        <DataTable
          columns={columns}
          rows={m.rows}
          rowKey={(r) => r.id}
          isLoading={m.isLoading}
          error={m.error}
          searchTerm={m.debouncedSearch}
          emptyTitle="No salespersons yet"
          emptyHint={mayCreate ? 'Add the first MR to start assigning doctors.' : undefined}
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add salesperson (MR)'}
        description="Field executive account and route zone"
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="salesperson-form"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending}
            >
              {mutation.isPending && <span className="loading loading-spinner loading-xs" />}
              {editing ? 'Save changes' : 'Save salesperson'}
            </button>
          </>
        }
      >
        <form id="salesperson-form" onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
          {mutation.isError && Object.keys(fields).length === 0 && (
            <FormAlert tone="error">{messageOf(mutation.error)}</FormAlert>
          )}

          <TextField
            label="Full name"
            required
            autoFocus
            placeholder="e.g. Hardik Solanki"
            value={form.name}
            error={fields.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <TextField
            label="Mobile number"
            type="tel"
            required
            inputMode="numeric"
            placeholder="98795 00000"
            hint="Ten digits. +91 and spaces are fine, they are stripped."
            value={form.mobile}
            error={fields.mobile}
            onChange={(e) => setForm({ ...form, mobile: e.target.value })}
          />
          <TextField
            label="Assigned territory / zone"
            required
            placeholder="e.g. Bardoli Town & Baben"
            value={form.zone}
            error={fields.zone}
            onChange={(e) => setForm({ ...form, zone: e.target.value })}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message={
          <>
            They will no longer appear in the team list or any picker.{' '}
            <strong>Their past sales stay exactly as they are.</strong> If they still have doctors
            assigned, move those first — the agency will be told rather than losing them.
          </>
        }
        busy={m.remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await m.remove.mutateAsync(removing.id);
            setRemoving(null);
          } catch {
            // The refusal is shown as a toast by the hook; the dialog stays so the
            // reason can be read next to what it refers to.
          }
        }}
        onClose={() => setRemoving(null)}
      />
    </>
  );
};
