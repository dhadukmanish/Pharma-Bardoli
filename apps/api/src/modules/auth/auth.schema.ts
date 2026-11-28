import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  password: z.string().min(1, 'Enter your password').max(200),
  rememberMe: z.boolean().optional(),
});

/**
 * Ten characters and nothing else. Composition rules (an uppercase, a digit, a symbol)
 * push people toward `Password1!` and a sticky note; length is what actually helps. The
 * panel shows the rule plainly rather than rejecting after the fact.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(200),
    newPassword: z
      .string()
      .min(10, 'Use at least 10 characters')
      .max(200, 'That is too long'),
    confirmPassword: z.string().min(1, 'Type the new password again'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'The two passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: 'The new password must be different from the current one',
    path: ['newPassword'],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
