import { z } from 'zod';

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'The invoice date must be a date')
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'That is not a real date')
  /**
   * A date in the future is almost always a typo in the year - and it would sit in the
   * ledger counting toward a scheme window it has no business in. Tomorrow is allowed,
   * so a bill written late in the evening is not refused over a timezone.
   */
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    const tomorrow = new Date(Date.now() + 36 * 3600 * 1000);
    return d.getTime() <= tomorrow.getTime();
  }, 'The invoice date cannot be in the future');

const saleItemInput = z.object({
  medicineId: z.string().uuid('Choose a medicine'),
  qty: z.coerce
    .number({ message: 'The quantity must be a number' })
    .int('Whole boxes only')
    .min(1, 'At least 1')
    .max(1_000_000, 'That quantity is too large'),
  /**
   * Optional: left out, the medicine master's rate is used. The agency does edit a line's
   * rate while billing, which is why it is accepted at all - but MRP is never accepted
   * from the client, because an invoice must not be able to claim a price the price list
   * never held.
   */
  netRate: z.coerce
    .number({ message: 'The rate must be a number' })
    .min(0, 'The rate cannot be negative')
    .max(999_999, 'That rate is too large')
    .optional(),
});

export const saveSaleInput = z.object({
  invoiceDate: isoDate,
  doctorId: z.string().uuid('Choose a doctor'),
  remark: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  items: z
    .array(saleItemInput)
    .min(1, 'Add at least one medicine')
    .max(100, 'That is too many lines for one invoice')
    /**
     * The same medicine twice on one invoice is a double-entry, not two sales - and it
     * makes the ledger read as though the doctor bought it twice. Merging silently would
     * hide the slip, so it is refused with the name of the duplicate.
     */
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, i) => {
        if (seen.has(item.medicineId)) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'medicineId'],
            message: 'This medicine is already on the invoice - change its quantity instead',
          });
        }
        seen.add(item.medicineId);
      });
    }),
});

export type SaveSaleInput = z.infer<typeof saveSaleInput>;
