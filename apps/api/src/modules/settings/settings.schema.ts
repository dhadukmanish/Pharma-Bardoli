import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

export const companyInput = z.object({
  name: z.string().trim().min(2, 'The agency name is too short').max(150),
  legalName: optionalText(200),

  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'That is not an email address'),

  phone: optionalText(30),
  website: optionalText(200),

  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  pincode: z
    .string()
    .trim()
    .max(10)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || /^\d{6}$/.test(v), 'An Indian pincode is 6 digits'),

  // A GSTIN is 15 characters in a fixed shape. Checked because a wrong one on an invoice
  // is the agency's problem, not the customer's, and it is cheap to catch here.
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .max(15)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine(
      (v) => v === null || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v),
      'That is not a valid GSTIN',
    ),

  pan: z
    .string()
    .trim()
    .toUpperCase()
    .max(10)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), 'That is not a valid PAN'),

  drugLicenceNo: optionalText(60),

  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
});

export const salesSettingsInput = z.object({
  /** Shown on the invoice number: INV-2026-27-0001. */
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Enter a prefix')
    .max(10)
    .regex(/^[A-Z0-9-]+$/, 'Letters, digits and dashes only'),
  invoicePadTo: z.coerce.number().int().min(1).max(10),
  allowNetRateOverride: z.boolean(),
  defaultQty: z.coerce.number().int().min(1).max(10_000),
});

export type CompanyInput = z.infer<typeof companyInput>;
export type SalesSettingsInput = z.infer<typeof salesSettingsInput>;
