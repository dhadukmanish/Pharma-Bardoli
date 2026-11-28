import { type FormEvent, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Medicine } from '@bpa/types';
import { can, formatRate } from '@bpa/shared';
import { useAuth } from '../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster } from '../hooks/useMaster';
import { DataTable, type Column } from '../components/DataTable';
import { MasterToolbar } from '../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../components/Modal';
import { FormAlert, TextField } from '../components/FormField';
import { ExportButton } from '../components/ExportButton';

const EMPTY = { name: '', pcs: '', mrp: '', netRate: '', hsnCode: '' };

export const MedicinesPage = () => {
  const user = useAuth((s) => s.user)!;
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'medicines:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'medicines:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'medicines:delete');

  const m = useMaster<Medicine>({ resource: '/medicines', label: 'Medicine' });

  const [editing, setEditing] = useState<Medicine | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState<Medicine | null>(null);

  const mutation = editing ? m.update : m.create;
  const fields = fieldErrorsOf(mutation.error);

  /**
   * The margin, worked out as they type. Two fields of similar numbers are easy to
   * transpose, and a net rate above MRP is refused by the server - showing the margin
   * makes the slip obvious before they get that far.
   */
  const mrp = Number(form.mrp);
  const net = Number(form.netRate);
  const marginPct =
    mrp > 0 && net > 0 && net <= mrp ? Math.round(((mrp - net) / mrp) * 100) : null;

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY);
    mutation.reset();
    setFormOpen(true);
  };

  const openEdit = (row: Medicine) => {
    setEditing(row);
    setForm({
      name: row.name,
      pcs: row.pcs,
      mrp: String(row.mrp),
      netRate: String(row.netRate),
      hsnCode: row.hsnCode ?? '',
    });
    m.update.reset();
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...form, mrp: Number(form.mrp), netRate: Number(form.netRate) };
    try {
      if (editing) await m.update.mutateAsync({ id: editing.id, body });
      else await m.create.mutateAsync(body);
      setFormOpen(false);
    } catch {
      /* field errors are rendered */
    }
  };

  const columns: Array<Column<Medicine>> = [
    {
      key: 'name',
      header: 'Medicine',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.name}</span>
            {!r.isActive && <span className="badge badge-xs badge-ghost">Inactive</span>}
          </div>
          <div className="text-xs opacity-60">{r.pcs}</div>
        </div>
      ),
    },
    { key: 'hsn', header: 'HSN', hideBelow: 'lg', numeric: true, render: (r) => r.hsnCode ?? '—' },
    {
      key: 'mrp',
      header: 'MRP',
      align: 'right',
      numeric: true,
      hideBelow: 'sm',
      render: (r) => <span className="opacity-70">{formatRate(r.mrp)}</span>,
    },
    {
      key: 'net',
      header: 'Net rate',
      align: 'right',
      numeric: true,
      render: (r) => <span className="font-semibold text-primary">{formatRate(r.netRate)}</span>,
    },
    {
      key: 'margin',
      header: 'Margin',
      align: 'right',
      numeric: true,
      hideBelow: 'md',
      render: (r) =>
        r.mrp > 0 ? (
          <span className="text-xs opacity-60">{Math.round(((r.mrp - r.netRate) / r.mrp) * 100)}%</span>
        ) : (
          '—'
        ),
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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Medicine Master</h1>
        <p className="text-sm opacity-60">
          The net rate is what scheme progress is counted on. MRP is shown to the doctor and
          never added up.
        </p>
      </div>

      <div className="card card-border bg-base-100">
        <MasterToolbar
          title="Medicine Price Master"
          subtitle="Packing, MRP and the agency net rate"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search medicine or packing…"
          addLabel="Add medicine"
          onAdd={mayCreate ? openAdd : undefined}
          extra={<ExportButton path="/exports/medicines" label="Export" permission="medicines:export" />}
        />
        <DataTable
          columns={columns}
          rows={m.rows}
          rowKey={(r) => r.id}
          isLoading={m.isLoading}
          error={m.error}
          searchTerm={m.debouncedSearch}
          emptyTitle="No medicines yet"
          emptyHint={mayCreate ? 'Add the items the agency bills, with their net rates.' : undefined}
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add medicine'}
        description="Packing, MRP and the doctor net rate"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="medicine-form"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending}
            >
              {mutation.isPending && <span className="loading loading-spinner loading-xs" />}
              {editing ? 'Save changes' : 'Add to price list'}
            </button>
          </>
        }
      >
        <form id="medicine-form" onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
          {mutation.isError && Object.keys(fields).length === 0 && (
            <div className="sm:col-span-2">
              <FormAlert tone="error">{messageOf(mutation.error)}</FormAlert>
            </div>
          )}

          <div className="sm:col-span-2">
            <TextField
              label="Medicine name"
              required
              autoFocus
              placeholder="e.g. Augmentin 625 Duo"
              value={form.name}
              error={fields.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <TextField
            label="Packing / PCS"
            required
            placeholder="e.g. 10x10 Tabs or 100ml Bottle"
            value={form.pcs}
            error={fields.pcs}
            onChange={(e) => setForm({ ...form, pcs: e.target.value })}
          />

          <TextField
            label="HSN code"
            placeholder="e.g. 30049099"
            hint="Optional."
            value={form.hsnCode}
            error={fields.hsnCode}
            onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
          />

          <TextField
            label="MRP (₹)"
            type="number"
            step="0.01"
            min={0}
            required
            inputMode="decimal"
            placeholder="223.00"
            value={form.mrp}
            error={fields.mrp}
            onChange={(e) => setForm({ ...form, mrp: e.target.value })}
          />

          <TextField
            label="Net rate (₹)"
            type="number"
            step="0.01"
            min={0}
            required
            inputMode="decimal"
            placeholder="170.00"
            hint={
              marginPct !== null
                ? `Margin ${marginPct}% — this is the rate scheme progress counts.`
                : 'Must not be more than the MRP.'
            }
            value={form.netRate}
            error={fields.netRate}
            onChange={(e) => setForm({ ...form, netRate: e.target.value })}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message={
          <>
            It leaves the price list and the sales picker.{' '}
            <strong>Invoices that already cite it keep their own rates and stay correct</strong> —
            a sale line copies the rate when it is saved, so nothing is rewritten.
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
    </div>
  );
};
