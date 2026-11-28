/**
 * The scheme master.
 *
 * The dates are the part that matters. A scheme's window is what every achieved total is
 * computed against, so changing `startDate` or `endDate` on a running scheme silently
 * re-scores every doctor on it - which is why the update path says so in the audit row and
 * the panel warns before saving.
 */

import type { Request } from 'express';
import type { Scheme as SchemeDto } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { conflict, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate, searchAcross } from '../../lib/list';
import type { AuthContext } from '../../middleware/auth';
import type { SchemeInput } from './masters.schema';

const SORTABLE = ['name', 'targetAmount', 'startDate', 'createdAt'] as const;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const asIso = (d: Date) => d.toISOString().slice(0, 10);

type SchemeRow = {
  id: string;
  name: string;
  targetAmount: unknown;
  details: string;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
  _count?: { doctorSchemes: number };
};

const toDto = (r: SchemeRow): SchemeDto => ({
  id: r.id,
  name: r.name,
  targetAmount: Number(r.targetAmount),
  details: r.details,
  startDate: asIso(r.startDate),
  endDate: asIso(r.endDate),
  isActive: r.isActive,
  joinedDoctorCount: r._count?.doctorSchemes,
});

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, { sortable: SORTABLE, defaultSort: 'startDate', defaultDir: 'desc', allowAll: true });

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...(q.search ? { OR: searchAcross(q.search, ['name', 'details'] as const) } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.scheme.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
      include: {
        // "Joined Drs" in the mockup. Cancelled joins are not a doctor on the scheme.
        _count: { select: { doctorSchemes: { where: { status: { not: 'CANCELLED' } } } } },
      },
    }),
    prisma.scheme.count({ where }),
  ]);

  return paginate(rows.map((r) => toDto(r as unknown as SchemeRow)), total, q);
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.scheme.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!row) throw notFound('That scheme is not here');
  return row;
};

export const get = async (auth: AuthContext, id: string) =>
  toDto((await findOwn(auth, id)) as unknown as SchemeRow);

const assertNameFree = async (auth: AuthContext, name: string, exceptId?: string) => {
  const clash = await prisma.scheme.findFirst({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw conflict(`There is already a scheme called ${name}`);
};

export const create = async (auth: AuthContext, input: SchemeInput, req: Request) => {
  await assertNameFree(auth, input.name);

  const row = await prisma.scheme.create({
    data: {
      organizationId: auth.organizationId,
      name: input.name,
      targetAmount: input.targetAmount,
      details: input.details,
      startDate: day(input.startDate),
      endDate: day(input.endDate),
      isActive: input.isActive ?? true,
      createdById: auth.userId,
      updatedById: auth.userId,
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Scheme',
    entityId: row.id,
    entityLabel: row.name,
    newValues: {
      name: row.name,
      targetAmount: Number(row.targetAmount),
      startDate: asIso(row.startDate),
      endDate: asIso(row.endDate),
    },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(row as unknown as SchemeRow);
};

export const update = async (auth: AuthContext, id: string, input: SchemeInput, req: Request) => {
  const before = await findOwn(auth, id);
  await assertNameFree(auth, input.name, id);

  const after = await prisma.scheme.update({
    where: { id },
    data: {
      name: input.name,
      targetAmount: input.targetAmount,
      details: input.details,
      startDate: day(input.startDate),
      endDate: day(input.endDate),
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      updatedById: auth.userId,
    },
  });

  const oldValues = {
    name: before.name,
    targetAmount: Number(before.targetAmount),
    details: before.details,
    startDate: asIso(before.startDate),
    endDate: asIso(before.endDate),
    isActive: before.isActive,
  };
  const newValues = {
    name: after.name,
    targetAmount: Number(after.targetAmount),
    details: after.details,
    startDate: asIso(after.startDate),
    endDate: asIso(after.endDate),
    isActive: after.isActive,
  };
  const changed = diffFields(oldValues, newValues);

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Scheme',
    entityId: after.id,
    entityLabel: after.name,
    oldValues,
    newValues,
    changedFields: changed,
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  /**
   * The panel shows this. Moving the window or the target re-scores every doctor on the
   * scheme, and the person who did it should be told rather than noticing later that
   * someone's progress bar moved on its own.
   *
   * Counted, not just "did the field change": changing the target of a scheme nobody has
   * joined re-scores nobody, and a warning about that teaches people to ignore warnings.
   */
  const scoringChanged = changed.some(
    (f) => f === 'startDate' || f === 'endDate' || f === 'targetAmount',
  );
  const affectedDoctors = scoringChanged
    ? await prisma.doctorScheme.count({ where: { schemeId: id, status: { not: 'CANCELLED' } } })
    : 0;

  return {
    scheme: toDto(after as unknown as SchemeRow),
    rescored: affectedDoctors > 0,
    affectedDoctors,
  };
};

/**
 * Soft delete, refused once doctors have joined. Their progress is computed against this
 * scheme's target and dates; removing it would leave those rows pointing at nothing.
 * `Scheme` is also `onDelete: Restrict` from `DoctorScheme` as a second line of defence.
 */
export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  const joined = await prisma.doctorScheme.count({
    where: { schemeId: id, status: { not: 'CANCELLED' } },
  });
  if (joined > 0) {
    throw conflict(
      `${joined} doctor${joined === 1 ? ' has' : 's have'} joined ${row.name}. Mark it inactive instead, so their progress stays.`,
    );
  }

  await prisma.scheme.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false, updatedById: auth.userId },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Scheme',
    entityId: id,
    entityLabel: row.name,
    oldValues: { name: row.name, targetAmount: Number(row.targetAmount) },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });
};

/** For the join form and its target/details preview. */
export const options = async (auth: AuthContext) => {
  const rows = await prisma.scheme.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      targetAmount: true,
      details: true,
      startDate: true,
      endDate: true,
    },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    targetAmount: Number(r.targetAmount),
    details: r.details,
    startDate: asIso(r.startDate),
    endDate: asIso(r.endDate),
  }));
};
