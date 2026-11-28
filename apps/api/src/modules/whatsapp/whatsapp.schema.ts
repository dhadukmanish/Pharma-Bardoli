import { z } from 'zod';

export const saveConfigSchema = z.object({
  enabled: z.boolean(),
  apiUrl: z.string().trim().url('That is not a web address').max(200),

  /**
   * Left out or empty means "keep the token already saved". The browser is never sent the
   * token, so it has nothing to send back unless someone is typing a new one.
   */
  token: z.string().trim().max(300).optional(),

  /** The sending WhatsApp number as the gateway knows it: digits only. */
  device: z
    .string()
    .trim()
    .max(20)
    .regex(/^\d*$/, 'Digits only, no spaces or +')
    .optional(),

  progressTemplate: z.string().trim().max(2000).optional(),
  achievedTemplate: z.string().trim().max(2000).optional(),
  summaryTemplate: z.string().trim().max(2000).optional(),

  /**
   * Where the salesperson summary goes. Unlike the templates, an empty string here means
   * "clear it" rather than "keep what is saved" - switching a notification off has to be
   * possible from the same form that switched it on.
   */
  summaryNumber: z
    .string()
    .trim()
    .max(20)
    .regex(/^\d*$/, 'Digits only, no spaces or +')
    .optional(),
});

export const testMessageSchema = z.object({
  to: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .transform((v) => (v.length === 12 && v.startsWith('91') ? v.slice(2) : v))
    .refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number'),
  message: z.string().trim().min(1).max(1000).optional(),
});

/** Queues a real message about a doctor, from one of the saved templates. */
export const notifySchema = z.object({
  doctorSchemeId: z.string().uuid(),
  kind: z.enum(['PROGRESS', 'ACHIEVED']),
});

export type SaveConfigInput = z.infer<typeof saveConfigSchema>;
export type TestMessageInput = z.infer<typeof testMessageSchema>;
export type NotifyInput = z.infer<typeof notifySchema>;
