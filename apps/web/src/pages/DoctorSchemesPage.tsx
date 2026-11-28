/**
 * Dr. Chosen Scheme — the join form and the register.
 *
 * The form previews the target and the wording the doctor is shown before anything is
 * saved, which is what the client's mockup did and the reason the agency trusts the
 * screen: they can read back exactly what they are promising.
 */

import { type FormEvent, useMemo, useState } from 'react';
import { CircleOff, Gift, Pencil, Trash2, TriangleAlert, Trophy, UserPlus } from 'lucide-react';
import type { DoctorSchemeStatus } from '@bpa/types';
import { can, formatDate, formatINR } from '@bpa/shared';
import { ApiError, api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { fieldErrorsOf, messageOf, useMaster, useOptions } from '../hooks/useMaster';
import { DataTable, type Column } from '../components/DataTable';
import { MasterToolbar } from '../components/MasterToolbar';
import { ConfirmDialog, Modal } from '../components/Modal';
import { FormAlert, SelectField, TextField, TextareaField } from '../components/FormField';
import { ProgressBar } from '../components/ProgressBar';
import { NotifyDoctorButton } from '../components/NotifyDoctorButton';
import { ExportButton } from '../components/ExportButton';
import { toast } from '../components/Toasts';

interface JoinRow {
  id: string;
  doctorId: string;
  doctorName: string;
  doctorCode: string | null;
  clinic: string;
  area: string;
  salespersonName: string | null;
  schemeId: string;
  schemeName: string;
  details: string;
  targetAmount: number;
  startDate: string;
  endDate: string;
  openingAmount: number;
  salesTotal: number;
  achieved: number;
  percent: number;
  remaining: number;
  isAchieved: boolean;
  status: DoctorSchemeStatus;
  storedStatus: DoctorSchemeStatus;
  notes: string | null;
  joinedAt: string;
}

interface DoctorOption {
  id: string;
  name: string;
  clinic: string;
  area: string;
  schemeName: string | null;
}

interface SchemeOption {
  id: string;
  name: string;
  targetAmount: number;
  details: string;
  startDate: string;
  endDate: string;
}

const STATUS_BADGE: Record<DoctorSchemeStatus, string> = {
  ACTIVE: 'badge badge-sm badge-soft',
  ACHIEVED: 'badge badge-sm badge-success badge-soft',
  CLOSED: 'badge badge-sm badge-ghost',
  CANCELLED: 'badge badge-sm badge-ghost',
};

export const DoctorSchemesPage = () => {
  const user = useAuth((s) => s.user)!;
  const mayAssign = can(user.permissions, user.isSuperAdmin, 'doctor_schemes:assign');
  const mayUpdate = can(user.permissions, user.isSuperAdmin, 'doctor_schemes:update');
  const mayDelete = can(user.permissions, user.isSuperAdmin, 'doctor_schemes:delete');

  const [status, setStatus] = useState<'ALL' | DoctorSchemeStatus>('ACTIVE');
  const params = useMemo(
    () =>
      status === 'ALL'
        ? undefined
        : // ACHIEVED is worked out from the sums rather than stored, so the server has to
          // see every candidate row to narrow by it - see the note in its service.
          { status, ...(status === 'ACHIEVED' ? { pageSize: 'all' as unknown as number } : {}) },
    [status],
  );

  const m = useMaster<JoinRow>({ resource: '/doctor-schemes', label: 'Scheme choice', params });
  const schemes = useOptions<SchemeOption>('/schemes');

  const [joinOpen, setJoinOpen] = useState(false);
  const [doctorId, setDoctorId] = useState('');
  const [schemeId, setSchemeId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const [editing, setEditing] = useState<JoinRow | null>(null);
  const [editOpening, setEditOpening] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [removing, setRemoving] = useState<JoinRow | null>(null);

  /**
   * Every doctor, not just the unjoined ones: moving a doctor from one scheme to another
   * is a thing the agency does, and the form handles it explicitly rather than hiding it.
   * The ones already on a scheme are labelled so the choice is informed.
   */
  const doctors = useOptions<DoctorOption>('/doctors');

  const chosenScheme = schemes.data?.find((s) => s.id === schemeId) ?? null;
  const chosenDoctor = doctors.data?.find((d) => d.id === doctorId) ?? null;

  const fields = fieldErrorsOf(m.create.error);

  const resetJoinForm = () => {
    setDoctorId('');
    setSchemeId('');
    setOpeningAmount('');
    setNotes('');
    setConflictMessage(null);
    m.create.reset();
  };

  const submitJoin = async (e: FormEvent, replaceActive = false) => {
    e.preventDefault();
    setConflictMessage(null);
    try {
      const res = await m.create.mutateAsync({
        doctorId,
        schemeId,
        openingAmount: openingAmount === '' ? 0 : Number(openingAmount),
        notes: notes || undefined,
        replaceActive,
      });
      const closed = (res as unknown as { closedPrevious: string | null }).closedPrevious;
      if (closed) toast.info(`Closed their previous choice: ${closed}`);
      setJoinOpen(false);
      resetJoinForm();
    } catch (err) {
      // A 409 here is the "they are already on another scheme" case, which is a question
      // rather than a failure - so it is shown with a button that answers it.
      if (err instanceof ApiError && err.status === 409) setConflictMessage(err.message);
    }
  };

  const openEdit = (row: JoinRow) => {
    setEditing(row);
    setEditOpening(String(row.openingAmount));
    setEditNotes(row.notes ?? '');
    m.update.reset();
  };

  const submitEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await m.update.mutateAsync({
        id: editing.id,
        body: { openingAmount: Number(editOpening || 0), notes: editNotes || undefined },
      });
      setEditing(null);
    } catch {
      /* field errors are rendered */
    }
  };

  const columns: Array<Column<JoinRow>> = [
    {
      key: 'doctor',
      header: 'Doctor',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.doctorName}</span>
            {r.doctorCode && <span className="badge badge-xs badge-ghost">{r.doctorCode}</span>}
          </div>
          <div className="truncate text-xs opacity-60">
            {r.clinic} · {r.area}
          </div>
        </div>
      ),
    },
    {
      key: 'scheme',
      header: 'Chosen scheme',
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{r.schemeName}</div>
          <div className="text-xs opacity-60">
            {formatDate(r.startDate)} – {formatDate(r.endDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'progress',
      header: 'Progress',
      render: (r) => (
        <div className="min-w-[11rem]">
          <ProgressBar achieved={r.achieved} target={r.targetAmount} showAmounts={false} />
          {r.openingAmount > 0 && (
            <p className="mt-0.5 text-xs opacity-50">
              includes {formatINR(r.openingAmount)} carried over
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'mr',
      header: 'Salesperson',
      hideBelow: 'lg',
      render: (r) => r.salespersonName ?? '—',
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (r) => (
        <span className={STATUS_BADGE[r.status]}>
          {r.status === 'ACHIEVED' && <Trophy className="size-3" />}
          {r.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          {/* Only for a live choice - there is nothing to tell a doctor about a scheme
              they have been moved off. */}
          {r.storedStatus === 'ACTIVE' && (
            <NotifyDoctorButton
              doctorSchemeId={r.id}
              doctorName={r.doctorName}
              isAchieved={r.isAchieved}
              compact
            />
          )}
          {mayUpdate && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="btn btn-ghost btn-xs btn-square"
              aria-label={`Edit ${r.doctorName}'s choice`}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          {mayDelete && r.storedStatus === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => setRemoving(r)}
              className="btn btn-ghost btn-xs btn-square text-error"
              aria-label={`Remove ${r.doctorName}'s choice`}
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
        <h1 className="text-xl font-bold">Dr. Chosen Scheme</h1>
        <p className="text-sm opacity-60">
          Which scheme each doctor has joined, and how far along they are. Progress is counted
          from their invoices inside the scheme&rsquo;s own dates.
        </p>
      </div>

      <div className="card card-border bg-base-100">
        <MasterToolbar
          title="Doctor Chosen Schemes"
          subtitle="Doctor, scheme, target and progress"
          search={m.search}
          onSearch={m.setSearch}
          searchPlaceholder="Search doctor, clinic or scheme…"
          addLabel="Join a doctor"
          onAdd={
            mayAssign
              ? () => {
                  resetJoinForm();
                  setJoinOpen(true);
                }
              : undefined
          }
          extra={
            <>
              <ExportButton path="/exports/scheme-progress" label="Export" permission="doctor_schemes:export" />
            <select
              className="select select-sm w-full sm:w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              aria-label="Filter by status"
            >
              <option value="ACTIVE">Active</option>
              <option value="ACHIEVED">Target reached</option>
              <option value="CLOSED">Closed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="ALL">All</option>
            </select>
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
          emptyTitle={
            status === 'ACHIEVED' ? 'Nobody has reached their target yet' : 'No scheme choices yet'
          }
          emptyHint={mayAssign ? 'Join a doctor to a scheme to start tracking them.' : undefined}
          pagination={m.pagination}
          onPageChange={m.setPage}
        />
      </div>

      {/* ------------------------------------------------------------- join */}
      <Modal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Join a doctor to a scheme"
        description="Pick the scheme the doctor has chosen"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJoinOpen(false)}>
              Cancel
            </button>
            {conflictMessage ? (
              <button
                type="button"
                className="btn btn-warning btn-sm"
                disabled={m.create.isPending}
                onClick={(e) => void submitJoin(e, true)}
              >
                {m.create.isPending && <span className="loading loading-spinner loading-xs" />}
                Move them anyway
              </button>
            ) : (
              <button
                type="submit"
                form="join-form"
                className="btn btn-primary btn-sm"
                disabled={m.create.isPending || !doctorId || !schemeId}
              >
                {m.create.isPending && <span className="loading loading-spinner loading-xs" />}
                Save scheme choice
              </button>
            )}
          </>
        }
      >
        <form
          id="join-form"
          onSubmit={(e) => void submitJoin(e)}
          className="flex flex-col gap-3"
          noValidate
        >
          {m.create.isError && !conflictMessage && Object.keys(fields).length === 0 && (
            <FormAlert tone="error">{messageOf(m.create.error)}</FormAlert>
          )}

          {conflictMessage && (
            <FormAlert tone="warning">
              {conflictMessage} Their progress on the new scheme starts from the invoices inside
              its own dates.
            </FormAlert>
          )}

          <SelectField
            label="Doctor"
            required
            placeholder="Choose a doctor"
            value={doctorId}
            error={fields.doctorId}
            onChange={(e) => {
              setDoctorId(e.target.value);
              setConflictMessage(null);
            }}
            options={(doctors.data ?? []).map((d) => ({
              value: d.id,
              label: d.schemeName ? `${d.name} — on ${d.schemeName}` : `${d.name} — no scheme yet`,
            }))}
          />

          {chosenDoctor && (
            <p className="-mt-1 text-xs opacity-60">
              {chosenDoctor.clinic} · {chosenDoctor.area}
            </p>
          )}

          <SelectField
            label="Chosen scheme"
            required
            placeholder="Choose a scheme"
            value={schemeId}
            error={fields.schemeId}
            onChange={(e) => {
              setSchemeId(e.target.value);
              setConflictMessage(null);
            }}
            options={(schemes.data ?? []).map((s) => ({
              value: s.id,
              label: `${s.name} — ${formatINR(s.targetAmount)}`,
            }))}
          />

          {/* The preview the mockup had: what is being promised, read back before saving. */}
          {chosenScheme ? (
            <div className="rounded-box border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                <span className="flex items-center gap-1.5">
                  <Gift className="size-4 text-primary" />
                  Scheme target
                </span>
                <span className="numeric">{formatINR(chosenScheme.targetAmount)}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed opacity-80">{chosenScheme.details}</p>
              <p className="mt-1.5 text-xs opacity-60">
                Counts invoices dated {formatDate(chosenScheme.startDate)} –{' '}
                {formatDate(chosenScheme.endDate)}
              </p>
            </div>
          ) : (
            <div className="rounded-box border border-base-300 bg-base-200 p-3 text-xs opacity-60">
              Choose a scheme to see its target and what the doctor gets.
            </div>
          )}

          <TextField
            label="Already purchased (₹)"
            type="number"
            step="0.01"
            min={0}
            inputMode="decimal"
            placeholder="0"
            hint="Business done toward this scheme before the panel was in use. Counted toward the target. Leave blank if none."
            value={openingAmount}
            error={fields.openingAmount}
            onChange={(e) => setOpeningAmount(e.target.value)}
          />

          <TextareaField
            label="Note"
            rows={2}
            placeholder="e.g. Carried over from the manual register"
            value={notes}
            error={fields.notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* ------------------------------------------------------------- edit */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.doctorName} — ${editing.schemeName}` : ''}
        description="The carried-over amount and the note. To change the scheme itself, use the join form."
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="edit-join-form"
              className="btn btn-primary btn-sm"
              disabled={m.update.isPending}
            >
              {m.update.isPending && <span className="loading loading-spinner loading-xs" />}
              Save changes
            </button>
          </>
        }
      >
        <form id="edit-join-form" onSubmit={submitEdit} className="flex flex-col gap-3" noValidate>
          {m.update.isError && (
            <FormAlert tone="error">{messageOf(m.update.error)}</FormAlert>
          )}

          {editing && (
            <>
              <div className="rounded-box border border-base-300 bg-base-200 p-3">
                <ProgressBar achieved={editing.achieved} target={editing.targetAmount} />
                <dl className="mt-2 grid grid-cols-2 gap-1 text-xs">
                  <dt className="opacity-60">From invoices</dt>
                  <dd className="numeric text-right">{formatINR(editing.salesTotal)}</dd>
                  <dt className="opacity-60">Carried over</dt>
                  <dd className="numeric text-right">{formatINR(editing.openingAmount)}</dd>
                </dl>
              </div>

              <TextField
                label="Already purchased (₹)"
                type="number"
                step="0.01"
                min={0}
                inputMode="decimal"
                hint="Changing this moves their progress bar immediately."
                value={editOpening}
                error={fieldErrorsOf(m.update.error).openingAmount}
                onChange={(e) => setEditOpening(e.target.value)}
              />

              <TextareaField
                label="Note"
                rows={2}
                value={editNotes}
                error={fieldErrorsOf(m.update.error).notes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </>
          )}
        </form>
      </Modal>

      {/* ------------------------------------------------------------- remove */}
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.doctorName ?? ''} from ${removing?.schemeName ?? ''}?`}
        confirmLabel="Remove choice"
        message={
          removing && (removing.salesTotal > 0 || removing.openingAmount > 0) ? (
            <div className="space-y-2">
              <p className="flex items-start gap-1.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  They have <strong className="numeric">{formatINR(removing.achieved)}</strong>{' '}
                  against this scheme.
                </span>
              </p>
              <p>
                The choice will be marked <strong>cancelled</strong> rather than deleted, so the
                record of them having been enrolled stays. Their invoices are untouched.
              </p>
            </div>
          ) : (
            <p className="flex items-start gap-1.5">
              <CircleOff className="mt-0.5 size-4 shrink-0 opacity-60" />
              <span>
                Nothing has been counted against this choice yet, so it will be deleted outright.
              </span>
            </p>
          )
        }
        busy={m.remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            const res = (await m.remove.mutateAsync(removing.id)) as unknown as {
              cancelled: boolean;
            };
            toast.info(res.cancelled ? 'Marked cancelled — the record stays' : 'Choice deleted');
            setRemoving(null);
          } catch {
            /* the reason is shown as a toast */
          }
        }}
        onClose={() => setRemoving(null)}
      />

      {!mayAssign && (
        <p className="flex items-center gap-1.5 text-xs opacity-60">
          <UserPlus className="size-3.5" />
          You can see the register but not change it.
        </p>
      )}
    </div>
  );
};
