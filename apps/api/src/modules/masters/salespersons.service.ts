/**
 * The salesperson (MR) master.
 *
 * Soft delete throughout: a salesperson who leaves still owns last quarter's sales, and
 * `Sale.salespersonId` is `onDelete: Restrict` precisely so that history cannot be
 * detached by tidying up the team list.
 */

import type { Request } from 'express';
import type { Salesperson as SalespersonDto } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { conflict, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate, searchAcross } from '../../lib/list';
import type { AuthContext } from '../../middleware/auth';
import type { SalespersonInput } from './masters.schema';

const SORTABLE = ['name', 'zone', 'createdAt'] as const;

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, { sortable: SORTABLE, defaultSort: 'name', allowAll: true });

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...(q.search ? { OR: searchAcross(q.search, ['name', 'zone', 'mobile'] as const) } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.salesperson.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
      include: {
        // The count the mockup shows in the "Assigned Doctors" column. Counted here rather
        // than in a second round of queries per row.
        _count: { select: { doctors: { where: { deletedAt: null } } } },
      },
    }),
    prisma.salesperson.count({ where }),
  ]);

  const items: SalespersonDto[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    mobile: r.mobile,
    zone: r.zone,
    userId: r.userId,
    isActive: r.isActive,
    doctorCount: r._count.doctors,
  }));

  return paginate(items, total, q);
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.salesperson.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!row) throw notFound('That salesperson is not here');
  return row;
};

export const get = async (auth: AuthContext, id: string) => findOwn(auth, id);

/** Two MRs with the same name is a data-entry slip, not a plan. Checked, not constrained. */
const assertNameFree = async (auth: AuthContext, name: string, exceptId?: string) => {
  const clash = await prisma.salesperson.findFirst({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw conflict(`There is already a salesperson called ${name}`);
};

export const create = async (auth: AuthContext, input: SalespersonInput, req: Request) => {
  await assertNameFree(auth, input.name);

  const row = await prisma.salesperson.create({
    data: {
      organizationId: auth.organizationId,
      name: input.name,
      mobile: input.mobile,
      zone: input.zone,
      isActive: input.isActive ?? true,
      createdById: auth.userId,
      updatedById: auth.userId,
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Salesperson',
    entityId: row.id,
    entityLabel: row.name,
    newValues: { name: row.name, mobile: row.mobile, zone: row.zone },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return row;
};

export const update = async (
  auth: AuthContext,
  id: string,
  input: SalespersonInput,
  req: Request,
) => {
  const before = await findOwn(auth, id);
  await assertNameFree(auth, input.name, id);

  const after = await prisma.salesperson.update({
    where: { id },
    data: {
      name: input.name,
      mobile: input.mobile,
      zone: input.zone,
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      updatedById: auth.userId,
    },
  });

  const oldValues = { name: before.name, mobile: before.mobile, zone: before.zone, isActive: before.isActive };
  const newValues = { name: after.name, mobile: after.mobile, zone: after.zone, isActive: after.isActive };

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Salesperson',
    entityId: after.id,
    entityLabel: after.name,
    oldValues,
    newValues,
    changedFields: diffFields(oldValues, newValues),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return after;
};

/**
 * Soft delete, and refused while doctors are still assigned.
 *
 * Cascading would silently take the doctors with them; reassigning them automatically
 * would guess at something only the agency knows. So it stops and says what to do - which
 * is the one behaviour that cannot lose anybody's data.
 */
export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  const doctors = await prisma.doctor.count({
    where: { salespersonId: id, deletedAt: null },
  });
  if (doctors > 0) {
    throw conflict(
      `${row.name} still has ${doctors} doctor${doctors === 1 ? '' : 's'} assigned. Move them to another salesperson first.`,
    );
  }

  await prisma.salesperson.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false, updatedById: auth.userId },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Salesperson',
    entityId: id,
    entityLabel: row.name,
    oldValues: { name: row.name, mobile: row.mobile, zone: row.zone },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });
};

/** For the dropdowns on the doctor form and the sales screen. */
export const options = async (auth: AuthContext) => {
  const rows = await prisma.salesperson.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, zone: true },
  });
  return rows;
};
