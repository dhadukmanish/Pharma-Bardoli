/**
 * How much a doctor has achieved toward their chosen scheme.
 *
 * This is the one calculation the whole product exists for, and it is computed here and
 * nowhere else - the register, the dashboard and any WhatsApp message all read it from
 * this file, so they cannot disagree about a figure the agency pays trips out on.
 *
 * There is no `achieved` column. A doctor's figure is:
 *
 *     SUM(sale_items.lineTotal) for their sales dated inside the scheme's window
 *   + DoctorScheme.openingAmount
 *
 * Raw SQL, deliberately. Each join carries its own window through its scheme, so a single
 * Prisma `groupBy` cannot scope the sum per row - it would need one query per distinct
 * window, or pulling every sale line into memory to add up in JavaScript. One join does
 * it in one round trip, and the LEFT JOINs mean a doctor with no sales yet comes back as
 * zero rather than missing from the result.
 *
 * Columns are camelCase and must be quoted: only table names are mapped to snake_case.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

interface SalesTotalRow {
  doctorSchemeId: string;
  salesTotal: Prisma.Decimal | null;
}

/**
 * Net sales inside each join's own scheme window, keyed by `DoctorScheme.id`.
 * `openingAmount` is NOT included - the caller adds it, because it already has the row.
 */
export const salesTotalsFor = async (
  organizationId: string,
  doctorSchemeIds: string[],
): Promise<Map<string, number>> => {
  if (doctorSchemeIds.length === 0) return new Map();

  const rows = await prisma.$queryRaw<SalesTotalRow[]>`
    SELECT ds.id                              AS "doctorSchemeId",
           COALESCE(SUM(si."lineTotal"), 0)   AS "salesTotal"
    FROM doctor_schemes ds
    JOIN schemes sc ON sc.id = ds."schemeId"
    LEFT JOIN sales s
           ON s."doctorId" = ds."doctorId"
          AND s."organizationId" = ds."organizationId"
          AND s."deletedAt" IS NULL
          AND s."invoiceDate" BETWEEN sc."startDate" AND sc."endDate"
    LEFT JOIN sale_items si ON si."saleId" = s.id
    WHERE ds."organizationId" = ${organizationId}::uuid
      AND ds.id = ANY(${doctorSchemeIds}::uuid[])
    GROUP BY ds.id
  `;

  return new Map(rows.map((r) => [r.doctorSchemeId, Number(r.salesTotal ?? 0)]));
};

/**
 * The same figure for one doctor's currently active join, or null when they have not
 * chosen a scheme. Used by the sales screen to show progress right after a save.
 */
export const activeProgressForDoctor = async (organizationId: string, doctorId: string) => {
  const join = await prisma.doctorScheme.findFirst({
    where: { organizationId, doctorId, status: 'ACTIVE' },
    orderBy: { joinedAt: 'desc' },
    include: {
      scheme: { select: { id: true, name: true, targetAmount: true, details: true } },
    },
  });
  if (!join) return null;

  const totals = await salesTotalsFor(organizationId, [join.id]);
  const achieved = (totals.get(join.id) ?? 0) + Number(join.openingAmount);

  return {
    doctorSchemeId: join.id,
    schemeId: join.scheme.id,
    schemeName: join.scheme.name,
    details: join.scheme.details,
    targetAmount: Number(join.scheme.targetAmount),
    achieved,
  };
};
