/**
 * Spreadsheet exports.
 *
 * Each one is guarded by the `:export` permission of the module it draws from, not by a
 * single blanket one - a salesperson who may export their own sales has no business
 * exporting the whole team's.
 *
 * Every export is row-scoped exactly like the screen it mirrors, and every one is audited:
 * taking the agency's doctor list out of the building is a thing worth a record of.
 */

import { Router } from 'express';
import type { Response } from 'express';
import { formatMobile } from '@bpa/shared';
import { prisma } from '../../lib/prisma';
import { asyncHandler } from '../../lib/http';
import { recordAudit } from '../../lib/audit';
import { exportFilename, toCsv, type CsvColumn } from '../../lib/csv';
import { salespersonWhere } from '../../lib/scope';
import { authOf, requirePermission } from '../../middleware/auth';
import { salesTotalsFor } from '../progress/progress.service';

export const exportRouter = Router();

const send = (res: Response, what: string, csv: string) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFilename(what)}"`);
  res.send(csv);
};

const asIso = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- doctors

exportRouter.get(
  '/doctors',
  requirePermission('doctors:export'),
  asyncHandler(async (req, res) => {
    const auth = authOf(req);
    const rows = await prisma.doctor.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null, ...salespersonWhere(auth) },
      orderBy: { name: 'asc' },
      include: {
        salesperson: { select: { name: true, zone: true } },
        doctorSchemes: {
          where: { status: 'ACTIVE' },
          take: 1,
          orderBy: { joinedAt: 'desc' },
          include: { scheme: { select: { name: true, targetAmount: true } } },
        },
      },
    });

    type Row = (typeof rows)[number];
    const columns: Array<CsvColumn<Row>> = [
      { header: 'Code', value: (r) => r.code },
      { header: 'Doctor', value: (r) => r.name },
      { header: 'Clinic', value: (r) => r.clinic },
      { header: 'Area', value: (r) => r.area },
      { header: 'Mobile', value: (r) => formatMobile(r.mobile) },
      { header: 'Salesperson', value: (r) => r.salesperson?.name ?? '' },
      { header: 'Territory', value: (r) => r.salesperson?.zone ?? '' },
      { header: 'Chosen scheme', value: (r) => r.doctorSchemes[0]?.scheme.name ?? '' },
      {
        header: 'Target',
        value: (r) =>
          r.doctorSchemes[0] ? Number(r.doctorSchemes[0].scheme.targetAmount) : null,
      },
      { header: 'Active', value: (r) => r.isActive },
    ];

    await recordAudit({
      organizationId: auth.organizationId,
      action: 'EXPORT',
      entityType: 'Doctor',
      entityLabel: `${rows.length} doctors`,
      actorId: auth.userId,
      actorEmail: auth.email,
      req,
    });

    send(res, 'doctors', toCsv(rows, columns));
  }),
);

// ---------------------------------------------------------------- sales

exportRouter.get(
  '/sales',
  requirePermission('sales:export'),
  asyncHandler(async (req, res) => {
    const auth = authOf(req);
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';

    const sales = await prisma.sale.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...salespersonWhere(auth),
        ...(from || to
          ? {
              invoiceDate: {
                ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}),
                ...(to ? { lte: new Date(`${to}T00:00:00Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ invoiceDate: 'desc' }, { invoiceNo: 'desc' }],
      include: {
        doctor: { select: { name: true, code: true, clinic: true } },
        salesperson: { select: { name: true } },
        items: { include: { medicine: { select: { name: true, pcs: true } } } },
      },
    });

    /**
     * One row per LINE, not per invoice. A spreadsheet of invoices cannot be pivoted by
     * medicine, which is the first thing anybody wants to do with it; the invoice number
     * repeats down the rows so it can still be grouped back up.
     */
    const lines = sales.flatMap((s) =>
      s.items.map((i) => ({
        invoiceNo: s.invoiceNo,
        invoiceDate: s.invoiceDate,
        doctorCode: s.doctor.code,
        doctorName: s.doctor.name,
        clinic: s.doctor.clinic,
        salesperson: s.salesperson?.name ?? '',
        medicine: i.medicine.name,
        pcs: i.medicine.pcs,
        qty: i.qty,
        mrp: Number(i.mrp),
        netRate: Number(i.netRate),
        lineTotal: Number(i.lineTotal),
        invoiceTotal: Number(s.netTotal),
        remark: s.remark ?? '',
      })),
    );

    type Line = (typeof lines)[number];
    const columns: Array<CsvColumn<Line>> = [
      { header: 'Invoice', value: (r) => r.invoiceNo },
      { header: 'Date', value: (r) => asIso(r.invoiceDate) },
      { header: 'Doctor code', value: (r) => r.doctorCode },
      { header: 'Doctor', value: (r) => r.doctorName },
      { header: 'Clinic', value: (r) => r.clinic },
      { header: 'Salesperson', value: (r) => r.salesperson },
      { header: 'Medicine', value: (r) => r.medicine },
      { header: 'Packing', value: (r) => r.pcs },
      { header: 'Qty', value: (r) => r.qty },
      { header: 'MRP', value: (r) => r.mrp },
      { header: 'Net rate', value: (r) => r.netRate },
      { header: 'Line total', value: (r) => r.lineTotal },
      { header: 'Invoice total', value: (r) => r.invoiceTotal },
      { header: 'Remark', value: (r) => r.remark },
    ];

    await recordAudit({
      organizationId: auth.organizationId,
      action: 'EXPORT',
      entityType: 'Sale',
      entityLabel: `${sales.length} invoices, ${lines.length} lines`,
      newValues: { from: from || null, to: to || null },
      actorId: auth.userId,
      actorEmail: auth.email,
      req,
    });

    send(res, 'sales', toCsv(lines, columns));
  }),
);

// ---------------------------------------------------------------- scheme progress

exportRouter.get(
  '/scheme-progress',
  requirePermission('doctor_schemes:export'),
  asyncHandler(async (req, res) => {
    const auth = authOf(req);
    const scope = salespersonWhere(auth);

    const joins = await prisma.doctorScheme.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'ACTIVE',
        ...(scope.salespersonId ? { doctor: { salespersonId: scope.salespersonId } } : {}),
      },
      include: {
        doctor: {
          select: {
            name: true,
            code: true,
            clinic: true,
            mobile: true,
            salesperson: { select: { name: true } },
          },
        },
        scheme: { select: { name: true, targetAmount: true, startDate: true, endDate: true } },
      },
    });

    // The one calculation, as everywhere else - an export that disagreed with the
    // dashboard would be worse than no export.
    const totals = await salesTotalsFor(
      auth.organizationId,
      joins.map((j) => j.id),
    );

    const rows = joins
      .map((j) => {
        const opening = Number(j.openingAmount);
        const sales = totals.get(j.id) ?? 0;
        const achieved = sales + opening;
        const target = Number(j.scheme.targetAmount);
        return {
          salesperson: j.doctor.salesperson?.name ?? '',
          doctorCode: j.doctor.code,
          doctor: j.doctor.name,
          clinic: j.doctor.clinic,
          mobile: formatMobile(j.doctor.mobile),
          scheme: j.scheme.name,
          windowFrom: asIso(j.scheme.startDate),
          windowTo: asIso(j.scheme.endDate),
          target,
          fromInvoices: sales,
          carriedOver: opening,
          achieved,
          percent: target > 0 ? Math.round((achieved / target) * 100) : 0,
          remaining: Math.max(0, target - achieved),
          reached: achieved >= target,
        };
      })
      .sort((a, b) => a.salesperson.localeCompare(b.salesperson) || b.percent - a.percent);

    type Row = (typeof rows)[number];
    const columns: Array<CsvColumn<Row>> = [
      { header: 'Salesperson', value: (r) => r.salesperson },
      { header: 'Doctor code', value: (r) => r.doctorCode },
      { header: 'Doctor', value: (r) => r.doctor },
      { header: 'Clinic', value: (r) => r.clinic },
      { header: 'Mobile', value: (r) => r.mobile },
      { header: 'Scheme', value: (r) => r.scheme },
      { header: 'Window from', value: (r) => r.windowFrom },
      { header: 'Window to', value: (r) => r.windowTo },
      { header: 'Target', value: (r) => r.target },
      { header: 'From invoices', value: (r) => r.fromInvoices },
      { header: 'Carried over', value: (r) => r.carriedOver },
      { header: 'Achieved', value: (r) => r.achieved },
      { header: 'Percent', value: (r) => r.percent },
      { header: 'Remaining', value: (r) => r.remaining },
      { header: 'Target reached', value: (r) => r.reached },
    ];

    await recordAudit({
      organizationId: auth.organizationId,
      action: 'EXPORT',
      entityType: 'DoctorScheme',
      entityLabel: `${rows.length} doctors`,
      actorId: auth.userId,
      actorEmail: auth.email,
      req,
    });

    send(res, 'scheme-progress', toCsv(rows, columns));
  }),
);

// ---------------------------------------------------------------- medicines

exportRouter.get(
  '/medicines',
  requirePermission('medicines:export'),
  asyncHandler(async (req, res) => {
    const auth = authOf(req);
    const rows = await prisma.medicine.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      orderBy: { name: 'asc' },
    });

    type Row = (typeof rows)[number];
    const columns: Array<CsvColumn<Row>> = [
      { header: 'Medicine', value: (r) => r.name },
      { header: 'Packing', value: (r) => r.pcs },
      { header: 'HSN', value: (r) => r.hsnCode },
      { header: 'MRP', value: (r) => Number(r.mrp) },
      { header: 'Net rate', value: (r) => Number(r.netRate) },
      {
        header: 'Margin %',
        value: (r) =>
          Number(r.mrp) > 0
            ? Math.round(((Number(r.mrp) - Number(r.netRate)) / Number(r.mrp)) * 100)
            : null,
      },
      { header: 'Active', value: (r) => r.isActive },
    ];

    await recordAudit({
      organizationId: auth.organizationId,
      action: 'EXPORT',
      entityType: 'Medicine',
      entityLabel: `${rows.length} medicines`,
      actorId: auth.userId,
      actorEmail: auth.email,
      req,
    });

    send(res, 'medicines', toCsv(rows, columns));
  }),
);
