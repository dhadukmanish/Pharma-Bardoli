/**
 * The dashboard the client's mockup specified: four figures across the top, then every
 * doctor grouped under the salesperson who calls on them.
 *
 * It computes nothing of its own. Every achieved figure comes from `salesTotalsFor` in
 * modules/progress, the same function the register reads - so the dashboard and the
 * register can never show a doctor two different numbers.
 *
 * One query for the joins, one for the totals, and the grouping in memory. This agency
 * tracks tens of doctors, not thousands, and the alternative - a GROUP BY that also has to
 * scope each sum to its own scheme window - would be a second, harder-to-check copy of a
 * calculation that already exists.
 */

import type { Request } from 'express';
import type { DashboardSummary, DoctorProgress, SalespersonProgress } from '@bpa/types';
import { schemeProgress } from '@bpa/shared';
import { prisma } from '../../lib/prisma';
import { forbidden } from '../../lib/http';
import { salespersonScope } from '../../lib/scope';
import type { AuthContext } from '../../middleware/auth';
import { salesTotalsFor } from '../progress/progress.service';

export const summary = async (auth: AuthContext, req: Request): Promise<DashboardSummary> => {
  const scope = salespersonScope(auth);

  const salespersonFilter =
    typeof req.query.salespersonId === 'string' && req.query.salespersonId !== 'ALL'
      ? req.query.salespersonId
      : '';
  const schemeFilter =
    typeof req.query.schemeId === 'string' && req.query.schemeId !== 'ALL'
      ? req.query.schemeId
      : '';

  // The filter can narrow what the caller may already see, never widen it.
  if (salespersonFilter && scope.scoped && salespersonFilter !== scope.salespersonId) {
    throw forbidden('You can only see your own doctors');
  }

  const effectiveSalesperson = scope.scoped ? scope.salespersonId : salespersonFilter;

  const joins = await prisma.doctorScheme.findMany({
    where: {
      organizationId: auth.organizationId,
      status: 'ACTIVE',
      ...(schemeFilter ? { schemeId: schemeFilter } : {}),
      doctor: {
        deletedAt: null,
        isActive: true,
        ...(effectiveSalesperson ? { salespersonId: effectiveSalesperson } : {}),
      },
    },
    include: {
      doctor: {
        select: {
          id: true,
          name: true,
          clinic: true,
          area: true,
          salespersonId: true,
          salesperson: { select: { id: true, name: true, zone: true } },
        },
      },
      scheme: { select: { id: true, name: true, targetAmount: true } },
    },
    orderBy: [{ doctor: { salesperson: { name: 'asc' } } }, { doctor: { name: 'asc' } }],
  });

  const totals = await salesTotalsFor(
    auth.organizationId,
    joins.map((j) => j.id),
  );

  const groups = new Map<string, SalespersonProgress>();
  let totalSchemeSales = 0;
  let achievedCount = 0;
  const activeSchemeIds = new Set<string>();

  for (const join of joins) {
    const achieved = (totals.get(join.id) ?? 0) + Number(join.openingAmount);
    const target = Number(join.scheme.targetAmount);
    const p = schemeProgress(achieved, target);

    totalSchemeSales += achieved;
    if (p.isAchieved) achievedCount += 1;
    activeSchemeIds.add(join.scheme.id);

    const doctorProgress: DoctorProgress = {
      doctorId: join.doctor.id,
      doctorName: join.doctor.name,
      clinic: join.doctor.clinic,
      area: join.doctor.area,
      schemeId: join.scheme.id,
      schemeName: join.scheme.name,
      targetAmount: target,
      achieved,
      percent: p.percent,
      remaining: p.remaining,
      isAchieved: p.isAchieved,
    };

    const sp = join.doctor.salesperson;
    // A doctor whose MR row was removed still has to appear somewhere, or the group totals
    // stop adding up to the figure in the KPI tile above them.
    const key = sp?.id ?? 'unassigned';
    const group =
      groups.get(key) ??
      ({
        salespersonId: key,
        salespersonName: sp?.name ?? 'Unassigned',
        zone: sp?.zone ?? '—',
        doctors: [],
        totalTarget: 0,
        totalAchieved: 0,
        percent: 0,
      } satisfies SalespersonProgress);

    group.doctors.push(doctorProgress);
    group.totalTarget += target;
    group.totalAchieved += achieved;
    groups.set(key, group);
  }

  const groupList = [...groups.values()].map((g) => ({
    ...g,
    // The group's own percentage against its own rolled-up target - not an average of the
    // doctors' percentages, which would weight a 50,000 target the same as a 1,50,000 one.
    percent: g.totalTarget > 0 ? Math.round((g.totalAchieved / g.totalTarget) * 100) : 0,
  }));

  /**
   * Doctors with no active scheme. Not one of the mockup's four tiles, but it is the one
   * number that tells the agency there is work to do - a doctor nobody has enrolled is
   * invisible on a dashboard that only shows enrolled ones.
   */
  const unenrolledDoctors = await prisma.doctor.count({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      isActive: true,
      ...(effectiveSalesperson ? { salespersonId: effectiveSalesperson } : {}),
      doctorSchemes: { none: { status: 'ACTIVE' } },
    },
  });

  return {
    totalSchemeSales: Math.round(totalSchemeSales * 100) / 100,
    enrolledDoctors: joins.length,
    activeSchemes: activeSchemeIds.size,
    achievedCount,
    trackedCount: joins.length,
    groups: groupList,
    unenrolledDoctors,
    salespersonCount: groupList.length,
  };
};
