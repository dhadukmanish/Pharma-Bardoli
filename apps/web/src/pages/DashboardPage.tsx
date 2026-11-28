/**
 * The dashboard: four headline figures, then every enrolled doctor as a meter, grouped
 * under the salesperson who calls on them.
 *
 * The form is deliberate. Four headline numbers are a KPI row of stat tiles, not a chart.
 * "Several ratios, one per named row, each against its own limit" is a meter list - a
 * name, a bar and a figure per row, bars aligned - which is also exactly what the client
 * drew. Nothing here needs a categorical palette, so nothing here uses one.
 *
 * Every number comes from `GET /dashboard`, which reads the same `salesTotalsFor` the
 * register does. The browser computes no totals of its own.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Gift,
  IndianRupee,
  Table2,
  Trophy,
  UserRound,
  UserRoundPlus,
  X,
} from 'lucide-react';
import type { DashboardSummary, Salesperson, Scheme } from '@bpa/types';
import { formatCompactINR, formatINR } from '@bpa/shared';
import { api } from '../lib/api-client';
import { useAuth } from '../lib/auth-store';
import { useOptions } from '../hooks/useMaster';
import { StatTile } from '../components/StatTile';
import { ProgressBar } from '../components/ProgressBar';
import { Modal } from '../components/Modal';

type SalespersonOption = Pick<Salesperson, 'id' | 'name' | 'zone'>;
type SchemeOption = Pick<Scheme, 'id' | 'name' | 'targetAmount'>;

export const DashboardPage = () => {
  const user = useAuth((s) => s.user)!;

  // Filters in one row above the figures, and they drive the query key - so the server
  // recomputes rather than the browser filtering a stale payload.
  const [salespersonId, setSalespersonId] = useState('ALL');
  const [schemeId, setSchemeId] = useState('ALL');
  const [tableOpen, setTableOpen] = useState(false);

  const salespersons = useOptions<SalespersonOption>('/salespersons');
  const schemes = useOptions<SchemeOption>('/schemes');

  const query = useQuery({
    queryKey: ['/dashboard', { salespersonId, schemeId }],
    queryFn: () =>
      api.get<DashboardSummary>(
        `/dashboard?salespersonId=${salespersonId}&schemeId=${schemeId}`,
      ),
    placeholderData: (prev) => prev,
  });

  const d = query.data;
  const filtered = salespersonId !== 'ALL' || schemeId !== 'ALL';

  /** Flattened for the table view, which exists so no figure is bar-and-colour only. */
  const tableRows = useMemo(
    () =>
      (d?.groups ?? []).flatMap((g) =>
        g.doctors.map((doc) => ({ group: g.salespersonName, ...doc })),
      ),
    [d],
  );

  if (query.error) {
    return (
      <div role="alert" className="alert alert-error alert-soft">
        <span>
          {query.error instanceof Error ? query.error.message : 'Could not load the dashboard'}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-xl font-bold">Scheme &amp; Sales Dashboard</h1>
          <p className="text-sm opacity-60">
            Each doctor&rsquo;s chosen scheme, their target, and what they have purchased
            inside the scheme&rsquo;s own dates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* An MR sees only their own doctors, so the filter would hold one option. */}
          {!user.salespersonId && (
            <select
              className="select select-sm w-full sm:w-48"
              value={salespersonId}
              onChange={(e) => setSalespersonId(e.target.value)}
              aria-label="Filter by salesperson"
            >
              <option value="ALL">All salespersons</option>
              {(salespersons.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          <select
            className="select select-sm w-full sm:w-52"
            value={schemeId}
            onChange={(e) => setSchemeId(e.target.value)}
            aria-label="Filter by scheme"
          >
            <option value="ALL">All schemes</option>
            {(schemes.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          {filtered && (
            <button
              type="button"
              onClick={() => {
                setSalespersonId('ALL');
                setSchemeId('ALL');
              }}
              className="btn btn-ghost btn-sm"
            >
              <X className="size-4" />
              Clear
            </button>
          )}

          <button
            type="button"
            onClick={() => setTableOpen(true)}
            className="btn btn-outline btn-sm"
            disabled={tableRows.length === 0}
          >
            <Table2 className="size-4" />
            <span className="hidden sm:inline">Table view</span>
          </button>
        </div>
      </div>

      {/* ---------------------------------------------------- the four figures */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Total scheme sales"
          // Compact on the tile, exact in the description - a lakh figure is easier to
          // take in at a glance, and the precise rupee is right underneath it.
          value={d ? formatCompactINR(d.totalSchemeSales) : '—'}
          description={d ? formatINR(d.totalSchemeSales) : undefined}
          icon={IndianRupee}
          tone="primary"
          loading={query.isPending}
        />
        <StatTile
          label="Enrolled doctors"
          value={d ? String(d.enrolledDoctors) : '—'}
          description={
            d
              ? `Across ${d.salespersonCount} salesperson${d.salespersonCount === 1 ? '' : 's'}`
              : undefined
          }
          icon={UserRound}
          loading={query.isPending}
        />
        <StatTile
          label="Active schemes"
          value={d ? String(d.activeSchemes) : '—'}
          description={d ? 'Schemes doctors are currently on' : undefined}
          icon={Gift}
          loading={query.isPending}
        />
        <StatTile
          label="Targets achieved"
          value={d ? `${d.achievedCount} / ${d.trackedCount}` : '—'}
          description={
            d
              ? d.trackedCount > 0
                ? `${Math.round((d.achievedCount / d.trackedCount) * 100)}% have qualified`
                : 'Nobody enrolled yet'
              : undefined
          }
          icon={Trophy}
          tone={d && d.achievedCount > 0 ? 'success' : 'neutral'}
          loading={query.isPending}
        />
      </div>

      {/* The number that says there is work to do. A doctor nobody has enrolled is
          otherwise invisible on a dashboard that only lists enrolled ones. */}
      {d && d.unenrolledDoctors > 0 && (
        <div role="alert" className="alert alert-info alert-soft">
          <UserRoundPlus className="size-5 shrink-0" />
          <span className="text-sm">
            {d.unenrolledDoctors} active doctor{d.unenrolledDoctors === 1 ? '' : 's'} have not
            joined a scheme, so nothing is being tracked for them.
          </span>
          <Link to="/doctor-schemes" className="btn btn-sm">
            Join them
          </Link>
        </div>
      )}

      {/* ---------------------------------------------------- the meter lists */}
      {query.isPending && !d ? (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <div key={i} className="card card-border bg-base-100">
              <div className="card-body gap-3">
                <div className="skeleton h-5 w-56" />
                <div className="skeleton h-14 w-full" />
                <div className="skeleton h-14 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : d && d.groups.length === 0 ? (
        <div className="card card-border bg-base-100">
          <div className="card-body items-center py-12 text-center">
            <Gift className="size-8 opacity-30" />
            <h2 className="text-sm font-semibold">
              {filtered ? 'Nothing matches these filters' : 'No doctors are on a scheme yet'}
            </h2>
            <p className="max-w-sm text-xs opacity-60">
              {filtered
                ? 'Clear the filters to see every enrolled doctor.'
                : 'Join a doctor to a scheme under Dr. Chosen Scheme, then their progress appears here as sales are entered.'}
            </p>
            {!filtered && (
              <Link to="/doctor-schemes" className="btn btn-primary btn-sm mt-2">
                Dr. Chosen Scheme
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {d?.groups.map((g) => (
            <section key={g.salespersonId} className="card card-border bg-base-100">
              <header className="flex flex-col gap-3 border-b border-base-300 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold">
                    {g.salespersonName}
                    <span className="ml-2 text-xs font-medium opacity-60">{g.zone}</span>
                  </h2>
                  <p className="text-xs opacity-60">
                    {g.doctors.length} doctor{g.doctors.length === 1 ? '' : 's'} under scheme
                    tracking
                  </p>
                </div>

                <div className="shrink-0 sm:text-right">
                  <div className="numeric text-sm font-bold">
                    {formatINR(g.totalAchieved)}
                    <span className="font-normal opacity-50"> / {formatINR(g.totalTarget)}</span>
                  </div>
                  {/* The group's own ratio against its own rolled-up target - not an
                      average of its doctors' percentages, which would weight a 50,000
                      target the same as a 1,50,000 one. */}
                  <div className="text-xs font-semibold text-primary">
                    Group progress {g.percent}%
                  </div>
                </div>
              </header>

              <ul className="divide-y divide-base-200">
                {g.doctors.map((doc) => (
                  <li
                    key={doc.doctorId}
                    className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:items-center sm:gap-6"
                  >
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold">{doc.doctorName}</h3>
                      <p className="truncate text-xs opacity-60">
                        {doc.clinic} · {doc.area}
                      </p>
                      <p className="mt-1 flex items-center gap-1 truncate text-xs">
                        <Gift className="size-3 shrink-0 text-primary" />
                        <span className="truncate">{doc.schemeName ?? 'No scheme'}</span>
                      </p>
                    </div>

                    {/* The bars line up down the column, which is what makes a meter list
                        readable - two doctors' progress compare by bar length alone. */}
                    <ProgressBar achieved={doc.achieved} target={doc.targetAmount} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* ---------------------------------------------------- table view */}
      <Modal
        open={tableOpen}
        onClose={() => setTableOpen(false)}
        title="Scheme progress"
        description="The same figures as numbers, so nothing is read from a bar alone."
        size="lg"
      >
        <div className="max-h-[60vh] overflow-auto">
          <table className="table table-sm table-pin-rows">
            <thead>
              <tr>
                <th>Doctor</th>
                <th>Salesperson</th>
                <th>Scheme</th>
                <th className="text-right">Achieved</th>
                <th className="text-right">Target</th>
                <th className="text-right">%</th>
                <th className="text-right">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((r) => (
                <tr key={r.doctorId}>
                  <td className="text-sm">{r.doctorName}</td>
                  <td className="text-xs opacity-70">{r.group}</td>
                  <td className="text-xs opacity-70">{r.schemeName ?? '—'}</td>
                  <td className="numeric text-right">{formatINR(r.achieved)}</td>
                  <td className="numeric text-right opacity-70">{formatINR(r.targetAmount)}</td>
                  <td className="numeric text-right font-medium">{r.percent}%</td>
                  <td className="numeric text-right">
                    {r.isAchieved ? (
                      <span className="text-success">Reached</span>
                    ) : (
                      formatINR(r.remaining)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            {d && (
              <tfoot>
                <tr>
                  <th colSpan={3} className="text-right">
                    Total
                  </th>
                  <th className="numeric text-right">{formatINR(d.totalSchemeSales)}</th>
                  <th colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Modal>
    </div>
  );
};
