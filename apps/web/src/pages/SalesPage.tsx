/**
 * Sales Entry and the ledger.
 *
 * The form is the busiest screen in the app and the one the agency spends its day in, so
 * it is built for typing rather than clicking: pick the doctor once, then add lines, and
 * the total adds up as you go. Choosing a medicine fills in its rates; the net rate stays
 * editable because the agency does change it while billing, and MRP does not because an
 * invoice must not claim a price the price list never held.
 */

import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarOff,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { can, formatDate, formatINR, formatRate } from '@bpa/shared';
import { ApiError, api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { fieldErrorsOf, messageOf, useDebounced, useOptions } from '../hooks/useMaster';
import { DataTable, type Column } from '../components/DataTable';
import { MasterToolbar } from '../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../components/Modal';
import { Combobox } from '../components/Combobox';
import { FormAlert, TextField } from '../components/FormField';
import { ProgressBar } from '../components/ProgressBar';
import { ExportButton } from '../components/ExportButton';
import { toast } from '../components/Toasts';

interface MedicineOption {
  id: string;
  name: string;
  pcs: string;
  mrp: number;
  netRate: number;
}

interface DoctorOption {
  id: string;
  name: string;
  clinic: string;
  area: string;
  schemeName: string | null;
  targetAmount: number | null;
}

interface SaleItemRow {
  id: string;
  medicineId: string;
  medicineName: string;
  pcs: string;
  qty: number;
  mrp: number;
  netRate: number;
  lineTotal: number;
}

interface SaleRow {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  doctorId: string;
  doctorName: string;
  doctorCode: string | null;
  clinic: string;
  salespersonName: string | null;
  remark: string | null;
  netTotal: number;
  items: SaleItemRow[];
}

interface SchemeFit {
  hasScheme: boolean;
  schemeName: string | null;
  countsTowardScheme: boolean;
  schemeStart?: string;
  schemeEnd?: string;
  progress: { achieved: number; targetAmount: number; schemeName: string } | null;
}

/** A line being typed. `netRate` is a string so a half-typed "22." does not become NaN. */
interface DraftLine {
  key: number;
  medicineId: string;
  qty: string;
  netRate: string;
}

const today = () => new Date().toISOString().slice(0, 10);
let lineKey = 1;
const blankLine = (): DraftLine => ({ key: lineKey++, medicineId: '', qty: '10', netRate: '' });

export const SalesPage = () => {
  const user = useAuth((s) => s.user)!;
  const qc = useQueryClient();
  const mayCreate = can(user.permissions, user.isSuperAdmin, 'sales:create');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'sales:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'sales:delete');

  const doctors = useOptions<DoctorOption>('/doctors');
  const medicines = useOptions<MedicineOption>('/medicines');
  const medById = useMemo(
    () => new Map((medicines.data ?? []).map((m) => [m.id, m])),
    [medicines.data],
  );

  // ----------------------------------------------------------------- ledger
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const [doctorFilter, setDoctorFilter] = useState('');

  useEffect(() => setPage(1), [debounced, doctorFilter]);

  const ledger = useQuery({
    queryKey: ['/sales', { page, search: debounced, doctorId: doctorFilter }],
    queryFn: () =>
      api.get<{
        items: SaleRow[];
        pagination: import('@bpa/types').PaginationMeta;
        filteredTotal: number;
      }>(
        `/sales?page=${page}&pageSize=25${debounced ? `&search=${encodeURIComponent(debounced)}` : ''}${
          doctorFilter ? `&doctorId=${doctorFilter}` : ''
        }`,
      ),
    placeholderData: (prev) => prev,
  });

  // ----------------------------------------------------------------- form
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SaleRow | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [doctorId, setDoctorId] = useState('');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [removing, setRemoving] = useState<SaleRow | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  /**
   * Asked as soon as a doctor and a date are both set, so "this will not count toward
   * their Goa trip" appears before any line is typed - not after saving.
   */
  const fit = useQuery({
    queryKey: ['/sales/scheme-fit', doctorId, invoiceDate],
    queryFn: () =>
      api.get<SchemeFit>(
        `/sales/scheme-fit?doctorId=${doctorId}&invoiceDate=${invoiceDate}`,
      ),
    enabled: formOpen && Boolean(doctorId) && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['/sales'] });
    void qc.invalidateQueries({ queryKey: ['/doctor-schemes'] });
    void qc.invalidateQueries({ queryKey: ['/sales/scheme-fit'] });
  };

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing
        ? api.put<{ sale: SaleRow; progress: SchemeFit['progress'] }>(`/sales/${editing.id}`, body)
        : api.post<{ sale: SaleRow; progress: SchemeFit['progress'] }>('/sales', body),
    onSuccess: (res) => {
      invalidate();
      const p = res.progress;
      toast.success(
        p
          ? `${res.sale.invoiceNo} saved — ${res.sale.doctorName} is now at ${formatINR(p.achieved)} of ${formatINR(p.targetAmount)}`
          : `${res.sale.invoiceNo} saved`,
      );
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      api.delete<{ invoiceNo: string; progress: SchemeFit['progress'] }>(`/sales/${id}`),
    onSuccess: (res) => {
      invalidate();
      toast.success(
        res.progress
          ? `${res.invoiceNo} removed — progress is back to ${formatINR(res.progress.achieved)}`
          : `${res.invoiceNo} removed`,
      );
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not remove it'),
  });

  const fields = fieldErrorsOf(save.error);

  /** The running total, computed the same way the server does: per line, then summed. */
  const draftTotal = lines.reduce((sum, l) => {
    const med = medById.get(l.medicineId);
    if (!med) return sum;
    const rate = l.netRate === '' ? med.netRate : Number(l.netRate);
    const qty = Number(l.qty);
    if (!Number.isFinite(rate) || !Number.isFinite(qty)) return sum;
    return sum + Math.round(qty * rate * 100) / 100;
  }, 0);

  const openAdd = () => {
    setEditing(null);
    setInvoiceDate(today());
    setDoctorId('');
    setRemark('');
    setLines([blankLine()]);
    save.reset();
    setFormOpen(true);
  };

  const openEdit = (row: SaleRow) => {
    setEditing(row);
    setInvoiceDate(row.invoiceDate);
    setDoctorId(row.doctorId);
    setRemark(row.remark ?? '');
    setLines(
      row.items.map((i) => ({
        key: lineKey++,
        medicineId: i.medicineId,
        qty: String(i.qty),
        // Carried as typed, so an edit does not silently reprice a line the agency had
        // deliberately changed.
        netRate: String(i.netRate),
      })),
    );
    save.reset();
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      invoiceDate,
      doctorId,
      remark: remark || undefined,
      items: lines
        .filter((l) => l.medicineId)
        .map((l) => ({
          medicineId: l.medicineId,
          qty: Number(l.qty),
          // Omitted when untouched, so the server uses the master rate rather than a
          // figure the browser rounded on the way past.
          ...(l.netRate === '' ? {} : { netRate: Number(l.netRate) }),
        })),
    };
    try {
      await save.mutateAsync(body);
      setFormOpen(false);
    } catch {
      /* field errors are rendered; keep the lines */
    }
  };

  const setLine = (key: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const doctorOptions = (doctors.data ?? []).map((d) => ({
    value: d.id,
    label: d.name,
    hint: d.schemeName ? `${d.clinic} · ${d.schemeName}` : `${d.clinic} · no scheme`,
  }));

  const medicineOptions = (medicines.data ?? []).map((m) => ({
    value: m.id,
    label: m.name,
    hint: m.pcs,
    trailing: formatRate(m.netRate),
  }));

  const columns: Array<Column<SaleRow>> = [
    {
      key: 'invoice',
      header: 'Invoice',
      render: (r) => (
        <div>
          <div className="numeric text-sm font-medium">{r.invoiceNo}</div>
          <div className="text-xs opacity-60">{formatDate(r.invoiceDate)}</div>
        </div>
      ),
    },
    {
      key: 'doctor',
      header: 'Doctor',
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{r.doctorName}</div>
          <div className="truncate text-xs opacity-60">{r.clinic}</div>
        </div>
      ),
    },
    {
      key: 'lines',
      header: 'Medicines',
      hideBelow: 'md',
      render: (r) => (
        <button
          type="button"
          onClick={() => setExpanded(expanded === r.id ? null : r.id)}
          className="link-hover link text-left text-xs"
        >
          {r.items.length} line{r.items.length === 1 ? '' : 's'} —{' '}
          {r.items
            .slice(0, 2)
            .map((i) => i.medicineName)
            .join(', ')}
          {r.items.length > 2 ? ` +${r.items.length - 2}` : ''}
        </button>
      ),
    },
    {
      key: 'mr',
      header: 'Salesperson',
      hideBelow: 'lg',
      render: (r) => <span className="text-xs">{r.salespersonName ?? '—'}</span>,
    },
    {
      key: 'remark',
      header: 'Remark',
      hideBelow: 'lg',
      render: (r) => <span className="text-xs opacity-70">{r.remark ?? '—'}</span>,
    },
    {
      key: 'total',
      header: 'Net total',
      align: 'right',
      numeric: true,
      render: (r) => <span className="font-semibold">{formatINR(r.netTotal)}</span>,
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
              aria-label={`Edit ${r.invoiceNo}`}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          {mayDelete && (
            <button
              type="button"
              onClick={() => setRemoving(r)}
              className="btn btn-ghost btn-xs btn-square text-error"
              aria-label={`Remove ${r.invoiceNo}`}
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const openRow = ledger.data?.items.find((r) => r.id === expanded) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold">Sales Entry</h1>
          <p className="text-sm opacity-60">
            One invoice can hold several medicines. Saving it moves the doctor&rsquo;s scheme
            progress straight away.
          </p>
        </div>
        {mayCreate && (
          <button type="button" onClick={openAdd} className="btn btn-primary btn-sm">
            <Plus className="size-4" />
            New sale entry
          </button>
        )}
      </div>

      <div className="card card-border bg-base-100">
        <MasterToolbar
          title="Recent Sales Ledger"
          subtitle={
            ledger.data
              ? `${ledger.data.pagination.total} invoice${ledger.data.pagination.total === 1 ? '' : 's'} · ${formatINR(ledger.data.filteredTotal)} in total`
              : 'All recorded doctor invoices'
          }
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search invoice, doctor, medicine…"
          extra={
            <>
              <ExportButton path="/exports/sales" label="Export sales" permission="sales:export" />
              <select
              className="select select-sm w-full sm:w-48"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              aria-label="Filter by doctor"
            >
              <option value="">All doctors</option>
              {(doctors.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            </>
          }
        />
        <DataTable
          columns={columns}
          rows={ledger.data?.items ?? []}
          rowKey={(r) => r.id}
          isLoading={ledger.isPending}
          error={ledger.error instanceof Error ? ledger.error.message : null}
          searchTerm={debounced}
          emptyTitle="No invoices yet"
          emptyHint={mayCreate ? 'Enter the first sale to start tracking scheme progress.' : undefined}
          pagination={ledger.data?.pagination}
          onPageChange={setPage}
        />
      </div>

      {/* --------------------------------------------------- line detail */}
      <Modal
        open={Boolean(openRow)}
        onClose={() => setExpanded(null)}
        title={openRow ? `${openRow.invoiceNo} — ${openRow.doctorName}` : ''}
        description={openRow ? formatDate(openRow.invoiceDate) : undefined}
        size="lg"
      >
        {openRow && (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th className="text-center">Qty</th>
                  <th className="text-right">MRP</th>
                  <th className="text-right">Net rate</th>
                  <th className="text-right">Line total</th>
                </tr>
              </thead>
              <tbody>
                {openRow.items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <div className="text-sm">{i.medicineName}</div>
                      <div className="text-xs opacity-60">{i.pcs}</div>
                    </td>
                    <td className="numeric text-center">{i.qty}</td>
                    <td className="numeric text-right opacity-60">{formatRate(i.mrp)}</td>
                    <td className="numeric text-right">{formatRate(i.netRate)}</td>
                    <td className="numeric text-right font-medium">{formatINR(i.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={4} className="text-right">
                    Net total
                  </th>
                  <th className="numeric text-right">{formatINR(openRow.netTotal)}</th>
                </tr>
              </tfoot>
            </table>
            <p className="mt-3 text-xs opacity-60">
              These rates are the ones that applied when the invoice was issued. Changing a
              price in the Medicine Master does not alter them.
            </p>
          </div>
        )}
      </Modal>

      {/* --------------------------------------------------- entry form */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.invoiceNo}` : 'New sale entry'}
        description={
          editing
            ? 'The invoice number does not change — it is on the doctor’s copy.'
            : 'Pick the doctor, then add the medicines'
        }
        size="lg"
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="rounded-field bg-neutral px-3 py-2 text-neutral-content">
              <span className="block text-xs opacity-70">Net total</span>
              <span className="numeric text-lg font-bold">{formatINR(draftTotal)}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="sale-form"
                className="btn btn-primary btn-sm"
                disabled={save.isPending || !doctorId || !lines.some((l) => l.medicineId)}
              >
                {save.isPending && <span className="loading loading-spinner loading-xs" />}
                {editing ? 'Save changes' : 'Save sale'}
              </button>
            </div>
          </div>
        }
      >
        <form id="sale-form" onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
          {save.isError && Object.keys(fields).length === 0 && (
            <FormAlert tone="error">{messageOf(save.error)}</FormAlert>
          )}
          {fields.items && <FormAlert tone="error">{fields.items}</FormAlert>}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Combobox
                label="Doctor"
                required
                options={doctorOptions}
                value={doctorId}
                onChange={setDoctorId}
                placeholder="Search a doctor…"
                error={fields.doctorId}
                disabled={Boolean(editing)}
                hint={editing ? 'An invoice cannot be moved to another doctor.' : undefined}
              />
            </div>
            <TextField
              label="Invoice date"
              type="date"
              required
              max={today()}
              value={invoiceDate}
              error={fields.invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>

          {/* The thing worth knowing before typing any lines. */}
          {fit.data && doctorId && (
            <>
              {!fit.data.hasScheme ? (
                <FormAlert tone="info">
                  This doctor has not joined a scheme, so the sale is recorded but counts toward
                  nothing. Join them under Dr. Chosen Scheme first if it should count.
                </FormAlert>
              ) : !fit.data.countsTowardScheme ? (
                <FormAlert tone="warning">
                  <span className="flex items-start gap-1.5">
                    <CalendarOff className="mt-0.5 size-4 shrink-0" />
                    <span>
                      This date is outside <strong>{fit.data.schemeName}</strong> (
                      {formatDate(fit.data.schemeStart)} – {formatDate(fit.data.schemeEnd)}), so the
                      invoice will <strong>not</strong> count toward their target.
                    </span>
                  </span>
                </FormAlert>
              ) : (
                fit.data.progress && (
                  <div className="rounded-box border border-base-300 bg-base-200 p-3">
                    <p className="mb-1.5 text-xs font-semibold opacity-70">
                      {fit.data.progress.schemeName} — before this invoice
                    </p>
                    <ProgressBar
                      achieved={fit.data.progress.achieved}
                      target={fit.data.progress.targetAmount}
                      showAmounts={false}
                    />
                    {draftTotal > 0 && (
                      <p className="mt-1.5 text-xs opacity-70">
                        After saving:{' '}
                        <strong className="numeric">
                          {formatINR(fit.data.progress.achieved + draftTotal)}
                        </strong>{' '}
                        of {formatINR(fit.data.progress.targetAmount)}
                      </p>
                    )}
                  </div>
                )
              )}
            </>
          )}

          <div className="divider my-0 text-xs">Medicines</div>

          <div className="flex flex-col gap-3">
            {lines.map((line, index) => {
              const med = medById.get(line.medicineId);
              const rate = line.netRate === '' ? (med?.netRate ?? 0) : Number(line.netRate);
              const lineTotal = med ? Math.round(Number(line.qty) * rate * 100) / 100 : 0;

              return (
                <div
                  key={line.key}
                  className="rounded-box border border-base-300 bg-base-200/40 p-3"
                >
                  <div className="grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <Combobox
                        label={`Medicine ${index + 1}`}
                        options={medicineOptions}
                        value={line.medicineId}
                        onChange={(v) => {
                          // Clearing the typed rate re-arms the master rate rather than
                          // carrying the previous medicine's across.
                          setLine(line.key, { medicineId: v, netRate: '' });
                        }}
                        placeholder="Search a medicine…"
                        error={fields[`items.${index}.medicineId`]}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <TextField
                        label="Qty"
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        value={line.qty}
                        error={fields[`items.${index}.qty`]}
                        onChange={(e) => setLine(line.key, { qty: e.target.value })}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <TextField
                        label="Net rate"
                        type="number"
                        step="0.01"
                        min={0}
                        inputMode="decimal"
                        placeholder={med ? String(med.netRate) : '—'}
                        value={line.netRate}
                        error={fields[`items.${index}.netRate`]}
                        onChange={(e) => setLine(line.key, { netRate: e.target.value })}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="label">
                        <span className="text-sm font-medium">MRP</span>
                      </label>
                      <input
                        type="text"
                        readOnly
                        tabIndex={-1}
                        aria-label="MRP, from the price list"
                        value={med ? formatRate(med.mrp) : '—'}
                        className="input input-disabled numeric w-full"
                      />
                    </div>

                    <div className="flex items-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() =>
                          setLines((ls) =>
                            ls.length === 1 ? [blankLine()] : ls.filter((l) => l.key !== line.key),
                          )
                        }
                        className="btn btn-ghost btn-sm btn-square text-error"
                        aria-label={`Remove line ${index + 1}`}
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </div>

                  {med && (
                    <p className="mt-1.5 text-xs opacity-60">
                      {med.pcs} · {line.netRate === '' ? 'master rate' : 'rate changed'} · line total{' '}
                      <strong className="numeric">{formatINR(lineTotal)}</strong>
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setLines((ls) => [...ls, blankLine()])}
            className="btn btn-outline btn-sm w-fit"
          >
            <Plus className="size-4" />
            Add another medicine
          </button>

          <TextField
            label="Remark / bill note"
            placeholder="e.g. Invoice #104 — monthly stock order"
            value={remark}
            error={fields.remark}
            onChange={(e) => setRemark(e.target.value)}
          />
        </form>
      </Modal>

      {/* --------------------------------------------------- remove */}
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.invoiceNo ?? ''}?`}
        confirmLabel="Remove invoice"
        message={
          removing && (
            <div className="space-y-2">
              <p className="flex items-start gap-1.5">
                <Receipt className="mt-0.5 size-4 shrink-0 opacity-60" />
                <span>
                  {removing.doctorName} · {formatINR(removing.netTotal)} ·{' '}
                  {removing.items.length} line{removing.items.length === 1 ? '' : 's'}
                </span>
              </p>
              <p className="flex items-start gap-1.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  Their scheme progress drops by this amount. The invoice number is{' '}
                  <strong>not</strong> reused — the gap is deliberate, so the numbering stays
                  auditable.
                </span>
              </p>
            </div>
          )
        }
        busy={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await remove.mutateAsync(removing.id);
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
