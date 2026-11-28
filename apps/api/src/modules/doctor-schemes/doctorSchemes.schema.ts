import { z } from 'zod';
import { DOCTOR_SCHEME_STATUSES } from '@bpa/types';

export const joinInput = z.object({
  doctorId: z.string().uuid('Choose a doctor'),
  schemeId: z.string().uuid('Choose a scheme'),

  /**
   * Purchase the doctor had already made toward this scheme before the agency started
   * using the panel. Counted toward the target alongside the invoices, which is what
   * makes a mid-year switch to this system show the right totals rather than resetting
   * everyone to zero.
   */
  openingAmount: z.coerce
    .number({ message: 'The opening amount must be a number' })
    .min(0, 'The opening amount cannot be negative')
    .max(99_999_999, 'That opening amount is too large')
    .optional()
    .transform((v) => (v === undefined ? 0 : Math.round(v * 100) / 100)),

  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),

  /**
   * Moving a doctor off a scheme they are already on is not something to do by accident -
   * their progress goes with them. So the API refuses it unless the caller says so, and
   * the panel asks first.
   */
  replaceActive: z.boolean().optional(),
});

export const updateJoinInput = z.object({
  openingAmount: z.coerce
    .number({ message: 'The opening amount must be a number' })
    .min(0, 'The opening amount cannot be negative')
    .max(99_999_999, 'That opening amount is too large')
    .transform((v) => Math.round(v * 100) / 100),

  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),

  // ACHIEVED is not settable by hand: it is a fact about the numbers, not an opinion, and
  // is derived when the register is read.
  status: z.enum(['ACTIVE', 'CLOSED', 'CANCELLED']).optional(),
});

export type JoinInput = z.infer<typeof joinInput>;
export type UpdateJoinInput = z.infer<typeof updateJoinInput>;

export const DOCTOR_SCHEME_STATUS_VALUES = DOCTOR_SCHEME_STATUSES;
