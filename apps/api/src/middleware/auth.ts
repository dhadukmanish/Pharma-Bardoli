/**
 * Who is calling, and may they.
 *
 * `requireAuth` verifies the access token and then loads the user from the database on
 * every request. That is a query per request, on purpose:
 *
 *   - `tokenVersion` has to be compared against the row, or "sign out everywhere" and a
 *     password change would not take effect until the access token expired.
 *   - permissions come from the row too, so revoking a permission applies on the next
 *     request rather than up to fifteen minutes later. Putting them in the token would
 *     make a stale token authoritative, which is the opposite of what a permission
 *     system is for.
 *
 * This agency has a handful of users. One indexed query to always be right is the correct
 * trade here, and if it ever stops being, the fix is a short-lived cache keyed by
 * `userId:tokenVersion` - not moving permissions into the token.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { PermissionKey } from '@bpa/types';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../lib/http';
import { verifyAccessToken } from '../lib/tokens';

export interface AuthContext {
  userId: string;
  organizationId: string;
  email: string;
  fullName: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  roles: string[];
  permissions: Set<string>;
  /** Set when this login belongs to an MR - what scopes them to their own doctors. */
  salespersonId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const bearerFrom = (req: Request): string | null => {
  const header = req.get('authorization');
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !value) return null;
  return value.trim();
};

export const loadAuthContext = async (userId: string, tokenVersion: number) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
      salesperson: { select: { id: true } },
    },
  });

  if (!user || user.deletedAt || !user.isActive) return null;
  if (user.status !== 'ACTIVE') return null;
  // The token was signed before a password change, a role change, or a forced sign-out.
  if (user.tokenVersion !== tokenVersion) return null;

  const permissions = new Set<string>();
  const roles: string[] = [];
  for (const ur of user.roles) {
    if (!ur.role.isActive || ur.role.deletedAt) continue;
    roles.push(ur.role.slug);
    for (const rp of ur.role.permissions) permissions.add(rp.permission.key);
  }

  const context: AuthContext = {
    userId: user.id,
    organizationId: user.organizationId,
    email: user.email,
    fullName: user.fullName,
    isSuperAdmin: user.isSuperAdmin,
    mustChangePassword: user.mustChangePassword,
    roles,
    permissions,
    salespersonId: user.salesperson?.id ?? null,
  };
  return context;
};

export const requireAuth: RequestHandler = (req, res, next) => {
  void (async () => {
    const raw = bearerFrom(req);
    if (!raw) return next(unauthorized('Please sign in'));

    const payload = verifyAccessToken(raw);
    if (!payload?.sub) return next(unauthorized('Your session has expired'));

    const context = await loadAuthContext(payload.sub, payload.tv);
    if (!context) return next(unauthorized('Your session is no longer valid'));

    req.auth = context;
    return next();
  })().catch(next);
};

/** A super admin bypasses the check - the same rule the sidebar applies. */
export const can = (auth: AuthContext, permission: PermissionKey): boolean =>
  auth.isSuperAdmin || auth.permissions.has(permission);

export const requirePermission =
  (permission: PermissionKey): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) return next(unauthorized('Please sign in'));
    if (!can(req.auth, permission)) {
      return next(forbidden('You do not have access to this'));
    }
    return next();
  };

/** Anything that can read or spend the agency's own credentials. */
export const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(unauthorized('Please sign in'));
  if (!req.auth.isSuperAdmin && !req.auth.roles.includes('admin')) {
    return next(forbidden('Only an administrator can do this'));
  }
  return next();
};

/**
 * Guards everything except the change-password route itself. Without it, an account
 * created with a one-time password could simply never use it and carry on working.
 */
export const blockUntilPasswordChanged: RequestHandler = (req, _res, next) => {
  if (req.auth?.mustChangePassword) {
    return next(forbidden('Please set a new password before continuing'));
  }
  return next();
};

export const authOf = (req: Request, _res?: Response): AuthContext => {
  if (!req.auth) throw unauthorized('Please sign in');
  return req.auth;
};

export type { NextFunction };
