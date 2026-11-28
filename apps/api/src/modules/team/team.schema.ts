import { z } from 'zod';

const mobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .transform((v) => (v.length === 12 && v.startsWith('91') ? v.slice(2) : v))
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number');

/**
 * Ten characters and nothing else, the same rule as the change-password form. Composition
 * rules push people toward `Password1!` and a sticky note; length is what actually helps.
 */
const password = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(200, 'That is too long');

export const createUserInput = z.object({
  fullName: z.string().trim().min(2, 'The name is too short').max(150),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  mobile,
  designation: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  employeeCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(30)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),

  /**
   * The account is always created with `mustChangePassword`, so this is a one-time way in
   * rather than their password. Whoever types it here knows it, which is exactly why they
   * cannot keep using it.
   */
  password,

  roleIds: z.array(z.string().uuid()).min(1, 'Give them at least one role'),

  /** Links the account to an MR, which is what scopes them to their own doctors. */
  salespersonId: z
    .string()
    .uuid()
    .optional()
    .nullable()
    .transform((v) => v ?? null),
});

export const updateUserInput = z.object({
  fullName: z.string().trim().min(2, 'The name is too short').max(150),
  mobile,
  designation: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  employeeCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(30)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  roleIds: z.array(z.string().uuid()).min(1, 'Give them at least one role'),
  salespersonId: z
    .string()
    .uuid()
    .optional()
    .nullable()
    .transform((v) => v ?? null),
  // The email is the login and is never changed here: it would silently move somebody's
  // account out from under them. Deactivate and create a new one instead.
});

export const resetPasswordInput = z.object({
  password,
});

export const roleInput = z.object({
  name: z.string().trim().min(2, 'The role name is too short').max(60),
  description: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const rolePermissionsInput = z.object({
  /** The full set the role should end up with - not a diff. */
  permissionKeys: z.array(z.string().max(80)).max(500),
});

export type CreateUserInput = z.infer<typeof createUserInput>;
export type UpdateUserInput = z.infer<typeof updateUserInput>;
export type ResetPasswordInput = z.infer<typeof resetPasswordInput>;
export type RoleInput = z.infer<typeof roleInput>;
export type RolePermissionsInput = z.infer<typeof rolePermissionsInput>;
