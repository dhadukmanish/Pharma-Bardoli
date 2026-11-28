import { z } from 'zod';

/**
 * Indian mobile numbers, stored as ten bare digits.
 *
 * Stored bare because that is what the WhatsApp gateway accepts and what a spreadsheet
 * import will contain; the panel formats them as `98250 11223` on the way out. Accepting
 * `+91 98250 11223` and `098250-11223` and normalising here means the agency can type a
 * number however they have it written down.
 */
const mobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .transform((v) => (v.length === 12 && v.startsWith('91') ? v.slice(2) : v))
  .transform((v) => (v.length === 11 && v.startsWith('0') ? v.slice(1) : v))
  .refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number');

const name = (label: string, max = 150) =>
  z.string().trim().min(2, `${label} is too short`).max(max, `${label} is too long`);

/** Money the agency types. Two decimals, never negative, and a sane ceiling. */
const rupees = (label: string, max = 99_999_999) =>
  z.coerce
    .number({ message: `${label} must be a number` })
    .min(0, `${label} cannot be negative`)
    .max(max, `${label} is too large`)
    .transform((v) => Math.round(v * 100) / 100);

const isoDate = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a date`)
    .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), `${label} is not a real date`);

// ---------------------------------------------------------------- salesperson

export const salespersonInput = z.object({
  name: name('The name'),
  mobile,
  zone: name('The territory', 200),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------- doctor

export const doctorInput = z.object({
  // Optional, and empty is stored as null rather than "" - the unique index on
  // [organizationId, code] would otherwise allow only one doctor without a code.
  code: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null)),
  name: name('The doctor name'),
  clinic: name('The hospital or clinic', 200),
  area: name('The area', 200),
  mobile,
  salespersonId: z.string().uuid('Choose a salesperson'),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------- scheme

export const schemeInput = z
  .object({
    name: name('The scheme name', 200),
    targetAmount: rupees('The target').refine((v) => v >= 1000, 'A target of at least 1,000'),
    details: z
      .string()
      .trim()
      .min(10, 'Describe what the doctor gets - this is what they are shown')
      .max(2000),
    startDate: isoDate('The start date'),
    endDate: isoDate('The end date'),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'The end date cannot be before the start date',
    path: ['endDate'],
  });

// ---------------------------------------------------------------- medicine

export const medicineInput = z
  .object({
    name: name('The medicine name', 200),
    pcs: z.string().trim().min(1, 'Enter the packing').max(60),
    mrp: rupees('The MRP', 999_999),
    netRate: rupees('The net rate', 999_999),
    hsnCode: z
      .string()
      .trim()
      .max(12)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
    isActive: z.boolean().optional(),
  })
  /**
   * A net rate above MRP is almost always a typo - two fields of similar numbers, typed
   * in a hurry - and it would quietly inflate every scheme total computed from it. Caught
   * here rather than discovered when a doctor's trip is approved on wrong figures.
   */
  .refine((v) => v.netRate <= v.mrp, {
    message: 'The net rate cannot be more than the MRP',
    path: ['netRate'],
  });

export type SalespersonInput = z.infer<typeof salespersonInput>;
export type DoctorInput = z.infer<typeof doctorInput>;
export type SchemeInput = z.infer<typeof schemeInput>;
export type MedicineInput = z.infer<typeof medicineInput>;
