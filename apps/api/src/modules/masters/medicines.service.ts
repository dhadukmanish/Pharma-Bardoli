/**
 * The medicine price master.
 *
 * `netRate` here is only the default a sales line starts from - the line copies it and may
 * be edited. So changing a price never rewrites an invoice, and a doctor's achieved total
 * cannot move because somebody corrected a rate next month.
 */

import type { Request } from 'express';
import type { Medicine as MedicineDto } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { conflict, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate, searchAcross } from '../../lib/list';
import type { AuthContext } from '../../middleware/auth';
import type { MedicineInput } from './masters.schema';

const SORTABLE = ['name', 'mrp', 'netRate', 'createdAt'] as const;

type MedicineRow = {
  id: string;
  name: string;
  pcs: string;
  mrp: unknown;
  netRate: unknown;
  hsnCode: string | null;
  isActive: boolean;
};

const toDto = (r: MedicineRow): MedicineDto => ({
  id: r.id,
  name: r.name,
  pcs: r.pcs,
  mrp: Number(r.mrp),
  netRate: Number(r.netRate),
  hsnCode: r.hsnCode,
  isActive: r.isActive,
});

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, { sortable: SORTABLE, defaultSort: 'name', allowAll: true });

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...(q.search ? { OR: searchAcross(q.search, ['name', 'pcs', 'hsnCode'] as const) } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.medicine.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
    }),
    prisma.medicine.count({ where }),
  ]);

  return paginate(rows.map((r) => toDto(r as unknown as MedicineRow)), total, q);
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.medicine.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!row) throw notFound('That medicine is not here');
  return row;
};

export const get = async (auth: AuthContext, id: string) =>
  toDto((await findOwn(auth, id)) as unknown as MedicineRow);

/**
 * The unique index is on the exact name, but `Pan-D Capsule` and `pan-d capsule` are the
 * same medicine to the agency, and two rows for one product would split its sales.
 */
const assertNameFree = async (auth: AuthContext, name: string, exceptId?: string) => {
  const clash = await prisma.medicine.findFirst({
    where: {
      organizationId: auth.organizationId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, deletedAt: true },
  });
  if (clash) {
    throw conflict(
      clash.deletedAt
        ? `${name} was removed earlier. Restore it instead of adding it again, so its sales stay joined up.`
        : `${name} is already in the price list`,
    );
  }
};

export const create = async (auth: AuthContext, input: MedicineInput, req: Request) => {
  await assertNameFree(auth, input.name);

  const row = await prisma.medicine.create({
    data: {
      organizationId: auth.organizationId,
      name: input.name,
      pcs: input.pcs,
      mrp: input.mrp,
      netRate: input.netRate,
      hsnCode: input.hsnCode,
      isActive: input.isActive ?? true,
      createdById: auth.userId,
      updatedById: auth.userId,
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Medicine',
    entityId: row.id,
    entityLabel: row.name,
    newValues: { name: row.name, pcs: row.pcs, mrp: Number(row.mrp), netRate: Number(row.netRate) },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(row as unknown as MedicineRow);
};

export const update = async (auth: AuthContext, id: string, input: MedicineInput, req: Request) => {
  const before = await findOwn(auth, id);
  await assertNameFree(auth, input.name, id);

  const after = await prisma.medicine.update({
    where: { id },
    data: {
      name: input.name,
      pcs: input.pcs,
      mrp: input.mrp,
      netRate: input.netRate,
      hsnCode: input.hsnCode,
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      updatedById: auth.userId,
    },
  });

  const oldValues = {
    name: before.name,
    pcs: before.pcs,
    mrp: Number(before.mrp),
    netRate: Number(before.netRate),
    hsnCode: before.hsnCode,
    isActive: before.isActive,
  };
  const newValues = {
    name: after.name,
    pcs: after.pcs,
    mrp: Number(after.mrp),
    netRate: Number(after.netRate),
    hsnCode: after.hsnCode,
    isActive: after.isActive,
  };

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Medicine',
    entityId: after.id,
    entityLabel: after.name,
    oldValues,
    newValues,
    changedFields: diffFields(oldValues, newValues),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(after as unknown as MedicineRow);
};

/**
 * Soft delete, always - never a hard one, even with no sales.
 *
 * `SaleItem.medicineId` is `onDelete: Restrict`, so a real delete would be refused by the
 * database the moment the medicine had ever been billed. Rather than offering a delete
 * that works only until the first invoice, it always hides instead: the row leaves the
 * price list and every invoice that cites it still reads correctly.
 */
export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  await prisma.medicine.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false, updatedById: auth.userId },
  });

  const billed = await prisma.saleItem.count({ where: { medicineId: id } });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Medicine',
    entityId: id,
    entityLabel: row.name,
    oldValues: { name: row.name, mrp: Number(row.mrp), netRate: Number(row.netRate) },
    newValues: { billedOnInvoices: billed },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { billedOnInvoices: billed };
};

/** For the sales screen's medicine picker, with the rates it auto-fills. */
export const options = async (auth: AuthContext) => {
  const rows = await prisma.medicine.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, pcs: true, mrp: true, netRate: true },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    pcs: r.pcs,
    mrp: Number(r.mrp),
    netRate: Number(r.netRate),
  }));
};
