/**
 * Dr. Chosen Scheme - which scheme each doctor has joined, and how far along they are.
 *
 * One ACTIVE join per doctor, enforced here rather than by a constraint: closing one and
 * opening the next is a two-step the agency drives, and a unique index would make the
 * intermediate state impossible to write.
 *
 * A doctor may hold several rows over time - one per scheme they have ever joined - which
 * is how last year's Goa trip stays on the record after this year's Kashmir one begins.
 */

import type { Request } from 'express';
import type { DoctorSchemeStatus } from '@bpa/types';
import { schemeProgress } from '@bpa/shared';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate } from '../../lib/list';
import { salespersonScope } from '../../lib/scope';
import type { AuthContext } from '../../middleware/auth';
import { salesTotalsFor } from '../progress/progress.service';
import type { JoinInput, UpdateJoinInput } from './doctorSchemes.schema';

const SORTABLE = ['joinedAt', 'status'] as const;

const asIso = (d: Date) => d.toISOString().slice(0, 10);

/** Scopes the register to an MR's own doctors, the same way the doctor list is scoped. */
const scopeWhere = (auth: AuthContext) => {
  const scope = salespersonScope(auth);
  return scope.scoped ? { doctor: { salespersonId: scope.salespersonId } } : {};
};

const JOIN_INCLUDE = {
  doctor: {
    select: {
      id: true,
      name: true,
      code: true,
      clinic: true,
      area: true,
      mobile: true,
      salespersonId: true,
      salesperson: { select: { name: true } },
    },
  },
  scheme: {
    select: {
      id: true,
      name: true,
      targetAmount: true,
      details: true,
      startDate: true,
      endDate: true,
      isActive: true,
    },
  },
} as const;

type JoinRow = Awaited<ReturnType<typeof prisma.doctorScheme.findFirstOrThrow>> & {
  doctor: {
    id: string;
    name: string;
    code: string | null;
    clinic: string;
    area: string;
    mobile: string;
    salespersonId: string;
    salesperson: { name: string } | null;
  };
  scheme: {
    id: string;
    name: string;
    targetAmount: unknown;
    details: string;
    startDate: Date;
    endDate: Date;
    isActive: boolean;
  };
};

/**
 * `status` as stored is what the agency set. ACHIEVED is never stored - it is read off the
 * numbers here, so a doctor who crosses their target overnight is ACHIEVED the next time
 * anyone looks, without a job having to run.
 */
const toDto = (r: JoinRow, salesTotal: number) => {
  const openingAmount = Number(r.openingAmount);
  const achieved = salesTotal + openingAmount;
  const target = Number(r.scheme.targetAmount);
  const progress = schemeProgress(achieved, target);

  const stored = r.status as DoctorSchemeStatus;
  const effectiveStatus: DoctorSchemeStatus =
    stored === 'ACTIVE' && progress.isAchieved ? 'ACHIEVED' : stored;

  return {
    id: r.id,
    doctorId: r.doctor.id,
    doctorName: r.doctor.name,
    doctorCode: r.doctor.code,
    clinic: r.doctor.clinic,
    area: r.doctor.area,
    mobile: r.doctor.mobile,
    salespersonId: r.doctor.salespersonId,
    salespersonName: r.doctor.salesperson?.name ?? null,

    schemeId: r.scheme.id,
    schemeName: r.scheme.name,
    details: r.scheme.details,
    targetAmount: target,
    startDate: asIso(r.scheme.startDate),
    endDate: asIso(r.scheme.endDate),
    schemeIsActive: r.scheme.isActive,

    joinedAt: r.joinedAt.toISOString(),
    openingAmount,
    /** Invoices only - shown next to the opening amount so the split is visible. */
    salesTotal,
    achieved,
    percent: progress.percent,
    remaining: progress.remaining,
    isAchieved: progress.isAchieved,
    status: effectiveStatus,
    storedStatus: stored,
    notes: r.notes,
  };
};

export type DoctorSchemeDto = ReturnType<typeof toDto>;

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, {
    sortable: SORTABLE,
    defaultSort: 'joinedAt',
    defaultDir: 'desc',
    allowAll: true,
  });

  const statusFilter =
    typeof req.query.status === 'string' && req.query.status !== 'ALL'
      ? (req.query.status as DoctorSchemeStatus)
      : null;
  const schemeFilter = typeof req.query.schemeId === 'string' ? req.query.schemeId : '';

  const where = {
    organizationId: auth.organizationId,
    ...scopeWhere(auth),
    ...(schemeFilter ? { schemeId: schemeFilter } : {}),
    /**
     * ACHIEVED is derived, so it cannot be filtered in SQL. Asking for it means asking for
     * ACTIVE rows and then keeping the ones over target - which is done after the totals
     * are known, below.
     */
    ...(statusFilter && statusFilter !== 'ACHIEVED' ? { status: statusFilter } : {}),
    ...(statusFilter === 'ACHIEVED' ? { status: 'ACTIVE' as const } : {}),
    ...(q.search
      ? {
          OR: [
            { doctor: { name: { contains: q.search, mode: 'insensitive' as const } } },
            { doctor: { clinic: { contains: q.search, mode: 'insensitive' as const } } },
            { scheme: { name: { contains: q.search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.doctorScheme.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
      include: JOIN_INCLUDE,
    }),
    prisma.doctorScheme.count({ where }),
  ]);

  const totals = await salesTotalsFor(
    auth.organizationId,
    rows.map((r) => r.id),
  );

  let items = rows.map((r) => toDto(r as unknown as JoinRow, totals.get(r.id) ?? 0));

  /**
   * The derived-status filters are applied here, after the sums. The page's `total` is
   * therefore the count before this narrowing - a known limitation of filtering on a
   * computed value, and the reason the panel's status filter also asks for `pageSize=all`.
   */
  if (statusFilter === 'ACHIEVED') items = items.filter((i) => i.isAchieved);

  return paginate(items, statusFilter === 'ACHIEVED' ? items.length : total, q);
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.doctorScheme.findFirst({
    where: { id, organizationId: auth.organizationId, ...scopeWhere(auth) },
    include: JOIN_INCLUDE,
  });
  if (!row) throw notFound('That scheme choice is not here');
  return row as unknown as JoinRow;
};

export const get = async (auth: AuthContext, id: string) => {
  const row = await findOwn(auth, id);
  const totals = await salesTotalsFor(auth.organizationId, [row.id]);
  return toDto(row, totals.get(row.id) ?? 0);
};

/**
 * Joins a doctor to a scheme.
 *
 * Four cases, and each is answered rather than guessed at:
 *   - already ACTIVE on this scheme        refused, nothing to do
 *   - joined this scheme before, cancelled revived, so the unique index is not in the way
 *   - ACTIVE on a DIFFERENT scheme         refused unless `replaceActive`, then closed
 *   - no active join                       created
 */
export const join = async (auth: AuthContext, input: JoinInput, req: Request) => {
  const doctor = await prisma.doctor.findFirst({
    where: {
      id: input.doctorId,
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(salespersonScope(auth).scoped
        ? { salespersonId: salespersonScope(auth).salespersonId }
        : {}),
    },
    select: { id: true, name: true, salespersonId: true },
  });
  if (!doctor) throw badRequest('That doctor is not here', { doctorId: 'Choose a doctor' });

  const scheme = await prisma.scheme.findFirst({
    where: { id: input.schemeId, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true, name: true, isActive: true },
  });
  if (!scheme) throw badRequest('That scheme is not here', { schemeId: 'Choose a scheme' });
  if (!scheme.isActive) {
    throw badRequest('That scheme is no longer running', {
      schemeId: 'Choose a scheme that is still active',
    });
  }

  const existingSame = await prisma.doctorScheme.findUnique({
    where: { doctorId_schemeId: { doctorId: doctor.id, schemeId: scheme.id } },
  });

  if (existingSame && existingSame.status === 'ACTIVE') {
    throw conflict(`${doctor.name} is already on ${scheme.name}`);
  }

  const activeOther = await prisma.doctorScheme.findFirst({
    where: { doctorId: doctor.id, status: 'ACTIVE', schemeId: { not: scheme.id } },
    include: { scheme: { select: { name: true } } },
  });

  if (activeOther && !input.replaceActive) {
    throw conflict(
      `${doctor.name} is currently on ${activeOther.scheme.name}. Moving them to ${scheme.name} closes that choice and their progress goes with it.`,
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    if (activeOther) {
      await tx.doctorScheme.update({
        where: { id: activeOther.id },
        data: { status: 'CLOSED', updatedById: auth.userId },
      });
    }

    // Revive rather than insert: [doctorId, schemeId] is unique, so a cancelled row from
    // an earlier attempt would otherwise block the doctor from ever rejoining.
    if (existingSame) {
      return tx.doctorScheme.update({
        where: { id: existingSame.id },
        data: {
          status: 'ACTIVE',
          joinedAt: new Date(),
          openingAmount: input.openingAmount,
          notes: input.notes,
          updatedById: auth.userId,
        },
        include: JOIN_INCLUDE,
      });
    }

    return tx.doctorScheme.create({
      data: {
        organizationId: auth.organizationId,
        doctorId: doctor.id,
        schemeId: scheme.id,
        openingAmount: input.openingAmount,
        notes: input.notes,
        status: 'ACTIVE',
        createdById: auth.userId,
        updatedById: auth.userId,
      },
      include: JOIN_INCLUDE,
    });
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: existingSame ? 'UPDATE' : 'CREATE',
    entityType: 'DoctorScheme',
    entityId: result.id,
    entityLabel: `${doctor.name} → ${scheme.name}`,
    newValues: {
      schemeName: scheme.name,
      openingAmount: input.openingAmount,
      ...(activeOther ? { closedPrevious: activeOther.scheme.name } : {}),
      ...(existingSame ? { revivedFrom: existingSame.status } : {}),
    },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  const totals = await salesTotalsFor(auth.organizationId, [result.id]);
  return {
    join: toDto(result as unknown as JoinRow, totals.get(result.id) ?? 0),
    closedPrevious: activeOther?.scheme.name ?? null,
  };
};

export const update = async (
  auth: AuthContext,
  id: string,
  input: UpdateJoinInput,
  req: Request,
) => {
  const before = await findOwn(auth, id);

  // Re-activating is a join, not an edit: it has to go through the checks above, or a
  // doctor could end up ACTIVE on two schemes at once.
  if (input.status === 'ACTIVE' && before.status !== 'ACTIVE') {
    const activeOther = await prisma.doctorScheme.findFirst({
      where: { doctorId: before.doctor.id, status: 'ACTIVE', id: { not: id } },
      include: { scheme: { select: { name: true } } },
    });
    if (activeOther) {
      throw conflict(
        `${before.doctor.name} is on ${activeOther.scheme.name}. Use the join form to move them, so the previous choice is closed properly.`,
      );
    }
  }

  const after = await prisma.doctorScheme.update({
    where: { id },
    data: {
      openingAmount: input.openingAmount,
      notes: input.notes,
      ...(input.status ? { status: input.status } : {}),
      updatedById: auth.userId,
    },
    include: JOIN_INCLUDE,
  });

  const oldValues = {
    openingAmount: Number(before.openingAmount),
    notes: before.notes,
    status: before.status,
  };
  const newValues = {
    openingAmount: Number(after.openingAmount),
    notes: after.notes,
    status: after.status,
  };

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'DoctorScheme',
    entityId: id,
    entityLabel: `${before.doctor.name} → ${before.scheme.name}`,
    oldValues,
    newValues,
    changedFields: diffFields(oldValues, newValues),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  const totals = await salesTotalsFor(auth.organizationId, [id]);
  return toDto(after as unknown as JoinRow, totals.get(id) ?? 0);
};

/**
 * Removing a scheme choice.
 *
 * Deleted outright only when it was a mistake with nothing behind it - no opening amount
 * and no sales in the window. Otherwise it is cancelled, because the row is the record of
 * a doctor having been enrolled, and the agency may need to show why a trip was promised.
 */
export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  const totals = await salesTotalsFor(auth.organizationId, [id]);
  const salesTotal = totals.get(id) ?? 0;
  const opening = Number(row.openingAmount);
  const hasHistory = salesTotal > 0 || opening > 0;

  if (hasHistory) {
    await prisma.doctorScheme.update({
      where: { id },
      data: { status: 'CANCELLED', updatedById: auth.userId },
    });
  } else {
    await prisma.doctorScheme.delete({ where: { id } });
  }

  await recordAudit({
    organizationId: auth.organizationId,
    action: hasHistory ? 'STATUS_CHANGE' : 'DELETE',
    entityType: 'DoctorScheme',
    entityId: id,
    entityLabel: `${row.doctor.name} → ${row.scheme.name}`,
    oldValues: { status: row.status, openingAmount: opening, salesInWindow: salesTotal },
    newValues: { status: hasHistory ? 'CANCELLED' : 'deleted' },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { cancelled: hasHistory, deleted: !hasHistory, salesTotal, openingAmount: opening };
};

/**
 * Doctors who have not joined anything yet, for the join form - so the agency is not
 * scrolling past the ones already enrolled to find the ones that need doing.
 */
export const unjoinedDoctors = async (auth: AuthContext) => {
  const scope = salespersonScope(auth);
  const rows = await prisma.doctor.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      isActive: true,
      ...(scope.scoped ? { salespersonId: scope.salespersonId } : {}),
      doctorSchemes: { none: { status: 'ACTIVE' } },
    },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, clinic: true, area: true },
  });
  return rows;
};

export const summary = async (auth: AuthContext) => {
  const rows = await prisma.doctorScheme.findMany({
    where: { organizationId: auth.organizationId, status: 'ACTIVE', ...scopeWhere(auth) },
    select: { id: true, openingAmount: true, scheme: { select: { targetAmount: true } } },
  });

  const totals = await salesTotalsFor(
    auth.organizationId,
    rows.map((r) => r.id),
  );

  let achievedCount = 0;
  for (const r of rows) {
    const achieved = (totals.get(r.id) ?? 0) + Number(r.openingAmount);
    if (achieved >= Number(r.scheme.targetAmount)) achievedCount += 1;
  }

  const unjoined = await prisma.doctor.count({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      isActive: true,
      ...(salespersonScope(auth).scoped
        ? { salespersonId: salespersonScope(auth).salespersonId }
        : {}),
      doctorSchemes: { none: { status: 'ACTIVE' } },
    },
  });

  return { activeJoins: rows.length, achievedCount, unjoinedDoctors: unjoined };
};

export const assertCanAssign = (auth: AuthContext) => {
  if (!auth.isSuperAdmin && !auth.permissions.has('doctor_schemes:assign')) {
    throw forbidden('You cannot join doctors to schemes');
  }
};
