/**
 * Row-level scoping: a field executive sees their own doctors and their own sales, not the
 * whole agency's.
 *
 * This is NOT the same question as permissions. `doctors:view` says someone may look at
 * doctors at all; this says which doctors. The RBAC tables cannot express the second, so
 * it lives here and is applied in each service's `where`.
 *
 * Decided by role rather than by whether a `Salesperson` row happens to be linked,
 * because the two are different facts: the owner may well also be an MR with their own
 * route, and must still see everything.
 */

import type { AuthContext } from '../middleware/auth';

/**
 * An id no row can have. Used when a salesperson-role account has no `Salesperson` row
 * linked - they are scoped to "their own" and own nothing, so they see nothing.
 *
 * Deliberately not "see everything": an account half-way through being set up should show
 * an empty list, not the whole agency's doctors.
 */
const IMPOSSIBLE_ID = '00000000-0000-0000-0000-000000000000';

export interface SalespersonScope {
  /** False for the owner and office staff: no row-level restriction at all. */
  scoped: boolean;
  /** The salespersonId to filter on when `scoped`. */
  salespersonId: string;
}

export const salespersonScope = (auth: AuthContext): SalespersonScope => {
  if (auth.isSuperAdmin) return { scoped: false, salespersonId: '' };
  if (auth.roles.includes('admin') || auth.roles.includes('manager')) {
    return { scoped: false, salespersonId: '' };
  }
  return { scoped: true, salespersonId: auth.salespersonId ?? IMPOSSIBLE_ID };
};

/** Spreads into a Prisma `where` - `{}` when unscoped, so it is always safe to include. */
export const salespersonWhere = (auth: AuthContext): { salespersonId?: string } => {
  const scope = salespersonScope(auth);
  return scope.scoped ? { salespersonId: scope.salespersonId } : {};
};
