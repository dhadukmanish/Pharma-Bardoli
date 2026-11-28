/**
 * Document numbers that never repeat.
 *
 * The mockup numbered invoices `'INV-' + (1001 + sales.length)`, which hands out a number
 * already in use the moment anything is deleted. This takes the number from a row in
 * `number_sequences` and bumps it in the same statement, so two sales saved at the same
 * instant cannot be given the same one.
 *
 * It MUST be called inside the same transaction as the document it numbers. Called
 * outside one, a failure further down the save leaves a gap in the sequence - not wrong,
 * but it invites the question of where invoice 0042 went.
 */

import type { Prisma } from '@prisma/client';

export interface SequenceRequest {
  organizationId: string;
  /** From Settings -> company.invoicePrefix. "INV" by default. */
  prefix: string;
  /** `2026-27`, from fiscalYearOf() in @bpa/shared. */
  fiscalYear: string;
  padTo?: number;
}

/**
 * `INV-2026-27-0001`.
 *
 * `upsert` then `update` rather than read-then-write: the unique index on
 * [organizationId, prefix, fiscalYear] makes the upsert safe under concurrency, and the
 * `increment` is atomic, so the returned value is this caller's alone.
 */
export const nextDocumentNumber = async (
  tx: Prisma.TransactionClient,
  { organizationId, prefix, fiscalYear, padTo }: SequenceRequest,
): Promise<string> => {
  const where = { organizationId_prefix_fiscalYear: { organizationId, prefix, fiscalYear } };

  await tx.numberSequence.upsert({
    where,
    update: {},
    create: { organizationId, prefix, fiscalYear, nextValue: 1, padTo: padTo ?? 4 },
  });

  const row = await tx.numberSequence.update({
    where,
    data: { nextValue: { increment: 1 } },
  });

  // `update` returns the row after the increment, so the number this caller owns is the
  // one before it.
  const mine = row.nextValue - 1;
  return `${prefix}-${fiscalYear}-${String(mine).padStart(row.padTo, '0')}`;
};
