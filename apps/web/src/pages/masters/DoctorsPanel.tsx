import { type FormEvent, useMemo, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Doctor, Salesperson } from '@bpa/types';
import { can, formatINR, formatMobile } from '@bpa/shared';
import { useAuth } from '../../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster, useOptions } from '../../hooks/useMaster';
import { DataTable, type Column } from '../../components/DataTable';
import { MasterToolbar } from '../../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { FormAlert, SelectField, TextField } from '../../components/FormField';
import { ExportButton } from '../../components/ExportButton';

type SalespersonOption = Pick<Salesperson, 'id' | 'name' | 'zone'>;

const EMPTY = { code: '', name: '', clinic: '', area: '', mobile: '', salespersonId: '' };

export const DoctorsPanel = () => {
  const user = useAuth((s) => s.user)!;
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'doctors:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'doctors:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'doctors:delete');
  const maySeeSalespersons = can(user.permissions, user.isSuperAdmin, 'salespersons:view');

  const [filterSp, setFilterSp] = useState('');
  // Only sent when set, so an empty filter is absent from the query key rather than ''.
  const params = useMemo(
    () => (filterSp ? { salespersonId: filterSp } : undefined),
    [filterSp],
  );

  const m = useMaster<Doctor>({ resource: '/doctors', label: 'Doctor', params });
  const salespersons = useOptions<SalespersonOption>('/salespersons', maySeeSalespersons);

  const [editing, setEditing] = useState<Doctor | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState<Doctor | null>(null);

  const mutation = editing ? m.update : m.create;
  const fields = fieldErrorsOf(mutation.error);

  const spOptions = (salespersons.data ?? []).map((s) => ({
    value: s.id,
    label: `${s.name} — ${s.zone}`,
  }));

  const openAdd = () => {
    setEditing(null);
    setForm({
      ...EMPTY,
      // An MR has exactly one choice; pre-select it rather than making them pick it.
      salespersonId: user.salespersonId ?? (spOptions.length === 1 ? spOptions[0].value : ''),
    });
    mutation.reset();
    setFormOpen(true);
  };

  const openEdit = (row: Doctor) => {
    setEditing(row);
    setForm({
      code: row.code ?? '',
      name: row.name,
      clinic: row.clinic,
      area: row.area,
      mobile: row.mobile,
      salespersonId: row.salespersonId,
    });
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
      /* field errors are rendered; keep what was typed */
    }
  };

  const columns: Array<Column<Doctor>> = [
    {
      key: 'doctor',
      header: 'Doctor & clinic',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.name}</span>
            {r.code && <span className="badge badge-xs badge-ghost">{r.code}</span>}
            {!r.isActive && <span className="badge badge-xs badge-ghost">Inactive</span>}
          </div>
          <div className="truncate text-xs opacity-60">{r.clinic}</div>
        </div>
      ),
    },
    {
      key: 'area',
      header: 'Area & mobile',
      hideBelow: 'sm',
      render: (r) => (
        <div>
          <div className="text-sm">{r.area}</div>
          <div className="numeric text-xs opacity-60">{formatMobile(r.mobile)}</div>
        </div>
      ),
    },
    {
      key: 'salesperson',
      header: 'Salesperson',
      hideBelow: 'md',
      render: (r) => r.salespersonName ?? '—',
    },
    {
      key: 'scheme',
      header: 'Chosen scheme',
      hideBelow: 'lg',
      render: (r) =>
        r.currentScheme ? (
          <div>
            <div className="truncate text-sm">{r.currentScheme.schemeName}</div>
            <div className="numeric text-xs opacity-60">
              target {formatINR(r.currentScheme.targetAmount)}
            </div>
          </div>
        ) : (
          <span className="badge badge-sm badge-ghost">Not chosen</span>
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
    <>
      <div className="card card-border bg-base-100">
        <MasterToolbar
          title="Doctor Group"
          subtitle="Registered doctors and their assigned MR"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search doctor, clinic or area…"
          addLabel="Add doctor"
          onAdd={mayCreate ? openAdd : undefined}
          extra={
            <>
              <ExportButton path="/exports/doctors" label="Export" permission="doctors:export" />

              {/* An MR already sees only their own, so the filter would be a dropdown
                  with one option in it. */}
              {maySeeSalespersons && spOptions.length > 1 && (
                <select
                  className="select select-sm w-full sm:w-48"
                  value={filterSp}
                  onChange={(e) => setFilterSp(e.target.value)}
                  aria-label="Filter by salesperson"
                >
                  <option value="">All salespersons</option>
                  {spOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </>
          }
        />
        <DataTable
          columns={columns}
          rows={m.rows}
          rowKey={(r) => r.id}
          isLoading={m.isLoading}
          error={m.error}
          searchTerm={m.debouncedSearch}
          emptyTitle="No doctors yet"
          emptyHint={mayCreate ? 'Add a doctor, then join them to a scheme.' : undefined}
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add doctor'}
        description="Doctor account and assigned salesperson"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="doctor-form"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending}
            >
              {mutation.isPending && <span className="loading loading-spinner loading-xs" />}
              {editing ? 'Save changes' : 'Save doctor'}
            </button>
          </>
        }
      >
        <form id="doctor-form" onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
          {mutation.isError && Object.keys(fields).length === 0 && (
            <div className="sm:col-span-2">
              <FormAlert tone="error">{messageOf(mutation.error)}</FormAlert>
            </div>
          )}

          <div className="sm:col-span-2">
            <TextField
              label="Doctor name"
              required
              autoFocus
              placeholder="e.g. Dr. Chirag Patel"
              value={form.name}
              error={fields.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <div className="sm:col-span-2">
            <TextField
              label="Hospital / clinic"
              required
              placeholder="e.g. Sanjivani Hospital"
              value={form.clinic}
              error={fields.clinic}
              onChange={(e) => setForm({ ...form, clinic: e.target.value })}
            />
          </div>

          <TextField
            label="Area / route"
            required
            placeholder="e.g. Station Road"
            value={form.area}
            error={fields.area}
            onChange={(e) => setForm({ ...form, area: e.target.value })}
          />

          <TextField
            label="Mobile number"
            type="tel"
            required
            inputMode="numeric"
            placeholder="98250 00000"
            value={form.mobile}
            error={fields.mobile}
            onChange={(e) => setForm({ ...form, mobile: e.target.value })}
          />

          <SelectField
            label="Assigned salesperson"
            required
            placeholder="Choose a salesperson"
            options={spOptions}
            // An MR cannot assign a doctor to a colleague, so the field is theirs and
            // fixed. The API refuses it too; this stops them trying.
            disabled={Boolean(user.salespersonId) && !maySeeSalespersons}
            value={form.salespersonId}
            error={fields.salespersonId}
            onChange={(e) => setForm({ ...form, salespersonId: e.target.value })}
          />

          <TextField
            label="Agency code"
            placeholder="e.g. D006"
            hint="Optional. Used to match rows on a spreadsheet import."
            value={form.code}
            error={fields.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message={
          <>
            They will leave the doctor list and every picker.{' '}
            <strong>If they have any invoices, the agency will refuse this</strong> and ask you to
            mark them inactive instead, so the sales history stays whole.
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
