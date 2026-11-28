/**
 * Sales entry and the ledger.
 *
 * Two things make this module more than CRUD, and both are about numbers staying true:
 *
 *  1. Rates are SNAPSHOT onto the line, not joined from the price master. Raising a price
 *     next month must not rewrite what an invoice said when it was issued, and it must not
 *     move a doctor's achieved total - which it would, since that total is a sum of these
 *     lines.
 *  2. The invoice number and the invoice are allocated in ONE transaction. Two sales saved
 *     at the same instant cannot be given the same number, and a save that fails half way
 *     leaves neither a number nor a row.
 *
 * Because achieved is derived, deleting a sale correctly reduces a doctor's progress with
 * no other bookkeeping - which is exactly why it was never stored.
 */

import type { Request } from 'express';
import { fiscalYearOf, isWithinScheme } from '@bpa/shared';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/http';
import { recordAudit } from '../../lib/audit';
import { parseListQuery, paginate } from '../../lib/list';
import { nextDocumentNumber } from '../../lib/sequence';
import { salespersonScope, salespersonWhere } from '../../lib/scope';
import type { AuthContext } from '../../middleware/auth';
import { activeProgressForDoctor } from '../progress/progress.service';
import type { SaveSaleInput } from './sales.schema';

const SORTABLE = ['invoiceDate', 'invoiceNo', 'netTotal', 'createdAt'] as const;

const asIso = (d: Date) => d.toISOString().slice(0, 10);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const SALE_INCLUDE = {
  doctor: { select: { id: true, name: true, code: true, clinic: true } },
  salesperson: { select: { id: true, name: true } },
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { medicine: { select: { id: true, name: true, pcs: true } } },
  },
} as const;

type SaleRow = {
  id: string;
  invoiceNo: string;
  invoiceDate: Date;
  remark: string | null;
  netTotal: unknown;
  createdAt: Date;
  doctor: { id: string; name: string; code: string | null; clinic: string };
  salesperson: { id: string; name: string } | null;
  items: Array<{
    id: string;
    medicineId: string;
    qty: number;
    mrp: unknown;
    netRate: unknown;
    lineTotal: unknown;
    medicine: { id: string; name: string; pcs: string };
  }>;
};

const toDto = (r: SaleRow) => ({
  id: r.id,
  invoiceNo: r.invoiceNo,
  invoiceDate: asIso(r.invoiceDate),
  doctorId: r.doctor.id,
  doctorName: r.doctor.name,
  doctorCode: r.doctor.code,
  clinic: r.doctor.clinic,
  salespersonId: r.salesperson?.id ?? '',
  salespersonName: r.salesperson?.name ?? null,
  remark: r.remark,
  netTotal: Number(r.netTotal),
  createdAt: r.createdAt.toISOString(),
  items: r.items.map((i) => ({
    id: i.id,
    medicineId: i.medicineId,
    medicineName: i.medicine.name,
    pcs: i.medicine.pcs,
    qty: i.qty,
    mrp: Number(i.mrp),
    netRate: Number(i.netRate),
    lineTotal: Number(i.lineTotal),
  })),
});

export type SaleDto = ReturnType<typeof toDto>;

/** Settings → company. Falls back to INV-0001 rather than refusing to bill. */
const numberingFor = async (organizationId: string) => {
  const row = await prisma.setting.findUnique({
    where: { organizationId_key: { organizationId, key: 'company' } },
  });
  const value = (row?.value ?? {}) as { invoicePrefix?: unknown; invoicePadTo?: unknown };
  const prefix =
    typeof value.invoicePrefix === 'string' && /^[A-Za-z0-9-]{1,10}$/.test(value.invoicePrefix)
      ? value.invoicePrefix.toUpperCase()
      : 'INV';
  const padTo =
    typeof value.invoicePadTo === 'number' && value.invoicePadTo >= 1 && value.invoicePadTo <= 10
      ? value.invoicePadTo
      : 4;
  return { prefix, padTo };
};

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, {
    sortable: SORTABLE,
    defaultSort: 'invoiceDate',
    defaultDir: 'desc',
    allowAll: true,
  });

  const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : '';
  const from = typeof req.query.from === 'string' ? req.query.from : '';
  const to = typeof req.query.to === 'string' ? req.query.to : '';

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...salespersonWhere(auth),
    ...(doctorId ? { doctorId } : {}),
    ...(from || to
      ? {
          invoiceDate: {
            ...(from ? { gte: day(from) } : {}),
            ...(to ? { lte: day(to) } : {}),
          },
        }
      : {}),
    ...(q.search
      ? {
          OR: [
            { invoiceNo: { contains: q.search, mode: 'insensitive' as const } },
            { remark: { contains: q.search, mode: 'insensitive' as const } },
            { doctor: { name: { contains: q.search, mode: 'insensitive' as const } } },
            { items: { some: { medicine: { name: { contains: q.search, mode: 'insensitive' as const } } } } },
          ],
        }
      : {}),
  };

  const [rows, total, sum] = await Promise.all([
    prisma.sale.findMany({
      where,
      // invoiceNo as the tie-break: several invoices share one date, and without it the
      // order of same-day rows changes between pages and rows appear twice or not at all.
      orderBy: [{ [q.sortBy]: q.sortDir }, { invoiceNo: 'desc' }],
      skip: q.skip,
      take: q.take,
      include: SALE_INCLUDE,
    }),
    prisma.sale.count({ where }),
    // The total across everything the filter matches, not just this page - what the
    // agency actually wants to read off the bottom of the ledger.
    prisma.sale.aggregate({ where, _sum: { netTotal: true } }),
  ]);

  return {
    ...paginate(rows.map((r) => toDto(r as unknown as SaleRow)), total, q),
    filteredTotal: Number(sum._sum.netTotal ?? 0),
  };
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.sale.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null, ...salespersonWhere(auth) },
    include: SALE_INCLUDE,
  });
  if (!row) throw notFound('That invoice is not here');
  return row as unknown as SaleRow;
};

export const get = async (auth: AuthContext, id: string) => toDto(await findOwn(auth, id));

/**
 * Resolves the doctor and prices every line from the master, returning what the sale rows
 * should hold. Shared by create and update so the two cannot price a line differently.
 */
const priceLines = async (auth: AuthContext, input: SaveSaleInput) => {
  const scope = salespersonScope(auth);
  const doctor = await prisma.doctor.findFirst({
    where: {
      id: input.doctorId,
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(scope.scoped ? { salespersonId: scope.salespersonId } : {}),
    },
    select: { id: true, name: true, salespersonId: true },
  });
  if (!doctor) throw badRequest('That doctor is not here', { doctorId: 'Choose a doctor' });

  const ids = input.items.map((i) => i.medicineId);
  const medicines = await prisma.medicine.findMany({
    where: { id: { in: ids }, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true, name: true, mrp: true, netRate: true },
  });
  const byId = new Map(medicines.map((m) => [m.id, m]));

  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw badRequest(
      `${missing.length} of the medicines on this invoice are no longer in the price list`,
    );
  }

  const lines = input.items.map((item) => {
    const med = byId.get(item.medicineId)!;
    const masterNet = Number(med.netRate);
    const mrp = Number(med.mrp);
    // The master rate unless the agency typed one. MRP is always the master's: an invoice
    // must not be able to claim a price the price list never held.
    const netRate = item.netRate === undefined ? masterNet : item.netRate;

    if (netRate > mrp) {
      throw badRequest(`The rate for ${med.name} is above its MRP of ${mrp}`, {
        items: `${med.name}: the rate cannot be more than the MRP`,
      });
    }

    return {
      medicineId: med.id,
      qty: item.qty,
      mrp,
      netRate,
      // Rounded per line, then summed - so the invoice total is the sum of what is
      // printed on it, rather than a figure that differs from adding the lines up.
      lineTotal: Math.round(item.qty * netRate * 100) / 100,
    };
  });

  const netTotal = Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;

  return { doctor, lines, netTotal };
};

/**
 * Whether this invoice's date falls inside the doctor's current scheme window. Returned so
 * the panel can say "this will not count toward their Goa trip" - which is the single most
 * useful thing to know at the moment of saving, and invisible otherwise.
 */
const schemeFitFor = async (organizationId: string, doctorId: string, invoiceDate: string) => {
  const join = await prisma.doctorScheme.findFirst({
    where: { organizationId, doctorId, status: 'ACTIVE' },
    orderBy: { joinedAt: 'desc' },
    include: { scheme: { select: { name: true, startDate: true, endDate: true } } },
  });
  if (!join) return { hasScheme: false, countsTowardScheme: false, schemeName: null };

  return {
    hasScheme: true,
    schemeName: join.scheme.name,
    countsTowardScheme: isWithinScheme(
      day(invoiceDate),
      join.scheme.startDate,
      join.scheme.endDate,
    ),
    schemeStart: asIso(join.scheme.startDate),
    schemeEnd: asIso(join.scheme.endDate),
  };
};

export const create = async (auth: AuthContext, input: SaveSaleInput, req: Request) => {
  const { doctor, lines, netTotal } = await priceLines(auth, input);
  const { prefix, padTo } = await numberingFor(auth.organizationId);
  const invoiceDate = day(input.invoiceDate);

  const sale = await prisma.$transaction(async (tx) => {
    const invoiceNo = await nextDocumentNumber(tx, {
      organizationId: auth.organizationId,
      prefix,
      fiscalYear: fiscalYearOf(invoiceDate),
      padTo,
    });

    return tx.sale.create({
      data: {
        organizationId: auth.organizationId,
        invoiceNo,
        invoiceDate,
        doctorId: doctor.id,
        // Copied from the doctor now, not joined later: reassigning them to another MR
        // must not move this sale's credit.
        salespersonId: doctor.salespersonId,
        remark: input.remark,
        netTotal,
        createdById: auth.userId,
        updatedById: auth.userId,
        items: { create: lines },
      },
      include: SALE_INCLUDE,
    });
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Sale',
    entityId: sale.id,
    entityLabel: `${sale.invoiceNo} — ${doctor.name}`,
    newValues: { invoiceNo: sale.invoiceNo, netTotal, lines: lines.length },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  // The progress bar the mockup moved "live" after a save - read back from the one
  // calculation rather than worked out in the browser.
  const [progress, schemeFit] = await Promise.all([
    activeProgressForDoctor(auth.organizationId, doctor.id),
    schemeFitFor(auth.organizationId, doctor.id, input.invoiceDate),
  ]);

  return { sale: toDto(sale as unknown as SaleRow), progress, schemeFit };
};

/**
 * Editing an invoice replaces its lines wholesale: delete and recreate inside one
 * transaction. Diffing them would be more code for no gain - the lines have no identity
 * the agency cares about, and nothing else references a `SaleItem`.
 *
 * The invoice NUMBER never changes. It is what the doctor has on their copy.
 */
export const update = async (
  auth: AuthContext,
  id: string,
  input: SaveSaleInput,
  req: Request,
) => {
  const before = await findOwn(auth, id);
  const { doctor, lines, netTotal } = await priceLines(auth, input);

  if (doctor.id !== before.doctor.id) {
    throw conflict(
      `${before.invoiceNo} was billed to ${before.doctor.name}. Delete it and enter a new invoice rather than moving it to another doctor.`,
    );
  }

  const after = await prisma.$transaction(async (tx) => {
    await tx.saleItem.deleteMany({ where: { saleId: id } });
    return tx.sale.update({
      where: { id },
      data: {
        invoiceDate: day(input.invoiceDate),
        remark: input.remark,
        netTotal,
        updatedById: auth.userId,
        items: { create: lines },
      },
      include: SALE_INCLUDE,
    });
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Sale',
    entityId: id,
    entityLabel: `${before.invoiceNo} — ${before.doctor.name}`,
    oldValues: {
      invoiceDate: asIso(before.invoiceDate),
      netTotal: Number(before.netTotal),
      lines: before.items.length,
    },
    newValues: { invoiceDate: input.invoiceDate, netTotal, lines: lines.length },
    changedFields: ['items', 'netTotal', 'invoiceDate', 'remark'],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  const [progress, schemeFit] = await Promise.all([
    activeProgressForDoctor(auth.organizationId, doctor.id),
    schemeFitFor(auth.organizationId, doctor.id, input.invoiceDate),
  ]);

  return { sale: toDto(after as unknown as SaleRow), progress, schemeFit };
};

/**
 * Soft delete. The number is NOT returned to the sequence - a gap in the invoice numbers
 * is correct and auditable; reusing 0042 for a different sale is not.
 */
export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const row = await findOwn(auth, id);

  await prisma.sale.update({
    where: { id },
    data: { deletedAt: new Date(), updatedById: auth.userId },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Sale',
    entityId: id,
    entityLabel: `${row.invoiceNo} — ${row.doctor.name}`,
    oldValues: {
      invoiceNo: row.invoiceNo,
      netTotal: Number(row.netTotal),
      invoiceDate: asIso(row.invoiceDate),
    },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  // Their bar moves down by exactly this invoice, with no other bookkeeping - the point
  // of never storing the total.
  const progress = await activeProgressForDoctor(auth.organizationId, row.doctor.id);
  return { removed: true, invoiceNo: row.invoiceNo, progress };
};

/** Asked as the doctor is picked, so the warning appears before any line is typed. */
export const schemeFit = async (auth: AuthContext, doctorId: string, invoiceDate: string) => {
  const scope = salespersonScope(auth);
  const doctor = await prisma.doctor.findFirst({
    where: {
      id: doctorId,
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(scope.scoped ? { salespersonId: scope.salespersonId } : {}),
    },
    select: { id: true },
  });
  if (!doctor) throw notFound('That doctor is not here');

  const [fit, progress] = await Promise.all([
    schemeFitFor(auth.organizationId, doctorId, invoiceDate),
    activeProgressForDoctor(auth.organizationId, doctorId),
  ]);
  return { ...fit, progress };
};
