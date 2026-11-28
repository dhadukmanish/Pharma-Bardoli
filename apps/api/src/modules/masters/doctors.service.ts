/**
 * The doctor master.
 *
 * The one module with row-level scoping: an MR sees their own doctors, the owner and
 * office staff see all of them. See lib/scope.ts for why that is decided by role.
 */

import type { Request } from 'express';
import type { Doctor as DoctorDto, DoctorSchemeStatus } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate, searchAcross } from '../../lib/list';
import { salespersonScope, salespersonWhere } from '../../lib/scope';
import type { AuthContext } from '../../middleware/auth';
import type { DoctorInput } from './masters.schema';

const SORTABLE = ['name', 'clinic', 'area', 'createdAt'] as const;

/** The doctor's current scheme, shaped for the list and the sales screen's hint. */
const currentSchemeSelect = {
  where: { status: 'ACTIVE' as const },
  orderBy: { joinedAt: 'desc' as const },
  take: 1,
  select: {
    id: true,
    schemeId: true,
    joinedAt: true,
    openingAmount: true,
    status: true,
    scheme: {
      select: { name: true, targetAmount: true, details: true, startDate: true, endDate: true },
    },
  },
};

type DoctorRow = {
  id: string;
  code: string | null;
  name: string;
  clinic: string;
  area: string;
  mobile: string;
  salespersonId: string;
  isActive: boolean;
  salesperson: { name: string } | null;
  doctorSchemes: Array<{
    id: string;
    schemeId: string;
    joinedAt: Date;
    openingAmount: unknown;
    status: string;
    scheme: {
      name: string;
      targetAmount: unknown;
      details: string;
      startDate: Date;
      endDate: Date;
    };
  }>;
};

const toDto = (r: DoctorRow): DoctorDto => {
  const join = r.doctorSchemes[0];
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    clinic: r.clinic,
    area: r.area,
    mobile: r.mobile,
    salespersonId: r.salespersonId,
    salespersonName: r.salesperson?.name,
    isActive: r.isActive,
    currentScheme: join
      ? {
          id: join.id,
          schemeId: join.schemeId,
          schemeName: join.scheme.name,
          // Decimal does not survive JSON, so it is converted at the edge - see the note
          // at the top of packages/types/src/pharma.ts.
          targetAmount: Number(join.scheme.targetAmount),
          details: join.scheme.details,
          startDate: join.scheme.startDate.toISOString().slice(0, 10),
          endDate: join.scheme.endDate.toISOString().slice(0, 10),
          joinedAt: join.joinedAt.toISOString(),
          openingAmount: Number(join.openingAmount),
          status: join.status as DoctorSchemeStatus,
        }
      : null,
  };
};

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, { sortable: SORTABLE, defaultSort: 'name', allowAll: true });

  // An explicit ?salespersonId= filter is allowed, but it can only narrow what the
  // caller may already see - it never widens it past their own scope.
  const requested = typeof req.query.salespersonId === 'string' ? req.query.salespersonId : '';
  const scope = salespersonScope(auth);
  if (requested && scope.scoped && requested !== scope.salespersonId) {
    throw forbidden('You can only see your own doctors');
  }

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...salespersonWhere(auth),
    ...(requested && !scope.scoped ? { salespersonId: requested } : {}),
    ...(q.search
      ? { OR: searchAcross(q.search, ['name', 'clinic', 'area', 'mobile', 'code'] as const) }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.doctor.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
      include: {
        salesperson: { select: { name: true } },
        doctorSchemes: currentSchemeSelect,
      },
    }),
    prisma.doctor.count({ where }),
  ]);

  return paginate(rows.map((r) => toDto(r as unknown as DoctorRow)), total, q);
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.doctor.findFirst({
    where: {
      id,
      organizationId: auth.organizationId,
      deletedAt: null,
      ...salespersonWhere(auth),
    },
    include: {
      salesperson: { select: { name: true } },
      doctorSchemes: currentSchemeSelect,
    },
  });
  // Deliberately the same message whether the doctor does not exist or belongs to another
  // MR. "You cannot see this one" tells a salesperson which of the agency's doctors exist.
  if (!row) throw notFound('That doctor is not here');
  return row;
};

export const get = async (auth: AuthContext, id: string) =>
  toDto((await findOwn(auth, id)) as unknown as DoctorRow);

/**
 * An MR may add a doctor, but only to their own round - otherwise "create" becomes a way
 * to move a colleague's doctor onto your own list.
 */
const assertAssignable = (auth: AuthContext, salespersonId: string) => {
  const scope = salespersonScope(auth);
  if (scope.scoped && salespersonId !== scope.salespersonId) {
    throw forbidden('You can only add doctors to your own territory');
  }
};

const assertSalespersonExists = async (auth: AuthContext, salespersonId: string) => {
  const sp = await prisma.salesperson.findFirst({
    where: { id: salespersonId, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!sp) throw badRequest('That salesperson is not here', { salespersonId: 'Choose a salesperson' });
};

const assertCodeFree = async (auth: AuthContext, code: string | null, exceptId?: string) => {
  if (!code) return;
  const clash = await prisma.doctor.findFirst({
    where: {
      organizationId: auth.organizationId,
      code,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, name: true, deletedAt: true },
  });
  if (clash) {
    throw conflict(
      clash.deletedAt
        ? `Code ${code} belonged to ${clash.name}, who has been removed. Use a different code.`
        : `Code ${code} is already ${clash.name}'s`,
      );
  }
};

export const create = async (auth: AuthContext, input: DoctorInput, req: Request) => {
  assertAssignable(auth, input.salespersonId);
  await assertSalespersonExists(auth, input.salespersonId);
  await assertCodeFree(auth, input.code);

  const row = await prisma.doctor.create({
    data: {
      organizationId: auth.organizationId,
      code: input.code,
      name: input.name,
      clinic: input.clinic,
      area: input.area,
      mobile: input.mobile,
      salespersonId: input.salespersonId,
      isActive: input.isActive ?? true,
      createdById: auth.userId,
      updatedById: auth.userId,
    },
    include: { salesperson: { select: { name: true } }, doctorSchemes: currentSchemeSelect },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Doctor',
    entityId: row.id,
    entityLabel: row.name,
    newValues: { name: row.name, clinic: row.clinic, area: row.area, mobile: row.mobile },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(row as unknown as DoctorRow);
};

export const update = async (auth: AuthContext, id: string, input: DoctorInput, req: Request) => {
  const before = await findOwn(auth, id);
  assertAssignable(auth, input.salespersonId);
  await assertSalespersonExists(auth, input.salespersonId);
  await assertCodeFree(auth, input.code, id);

  const after = await prisma.doctor.update({
    where: { id },
    data: {
      code: input.code,
      name: input.name,
      clinic: input.clinic,
      area: input.area,
      mobile: input.mobile,
      // Reassigning a doctor moves who calls on them from now on. It does NOT move their
      // past sales: Sale.salespersonId was copied at save time, on purpose.
      salespersonId: input.salespersonId,
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      updatedById: auth.userId,
    },
    include: { salesperson: { select: { name: true } }, doctorSchemes: currentSchemeSelect },
  });

  const oldValues = {
    code: before.code,
    name: before.name,
    clinic: before.clinic,
    area: before.area,
    mobile: before.mobile,
    salespersonId: before.salespersonId,
    isActive: before.isActive,
  };
  const newValues = {
    code: after.code,
    name: after.name,
    clinic: after.clinic,
    area: after.area,
    mobile: after.mobile,
    salespersonId: after.salespersonId,
    isActive: after.isActive,
  };

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Doctor',
    entityId: after.id,
    entityLabel: after.name,
    oldValues,
    newValues,
    changedFields: diffFields(oldValues, newValues),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(after as unknown as DoctorRow);
};

export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  const sales = await prisma.sale.count({ where: { doctorId: id, deletedAt: null } });
  if (sales > 0) {
    throw conflict(
      `${row.name} has ${sales} invoice${sales === 1 ? '' : 's'} recorded. Mark them inactive instead of removing them, so the sales history stays.`,
    );
  }

  await prisma.doctor.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false, updatedById: auth.userId },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Doctor',
    entityId: id,
    entityLabel: row.name,
    oldValues: { name: row.name, clinic: row.clinic, mobile: row.mobile },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });
};

/** For the doctor pickers. Scoped, so an MR's picker holds only their own. */
export const options = async (auth: AuthContext) => {
  const rows = await prisma.doctor.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      isActive: true,
      ...salespersonWhere(auth),
    },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      clinic: true,
      area: true,
      salespersonId: true,
      doctorSchemes: currentSchemeSelect,
    },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    clinic: r.clinic,
    area: r.area,
    salespersonId: r.salespersonId,
    schemeName: r.doctorSchemes[0]?.scheme.name ?? null,
    targetAmount: r.doctorSchemes[0] ? Number(r.doctorSchemes[0].scheme.targetAmount) : null,
  }));
};
