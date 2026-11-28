/**
 * Sign in, stay signed in, sign out.
 *
 * The refresh design is rotation with families, which is what makes a stolen refresh token
 * worth little:
 *
 *   - every refresh revokes the token it was given and issues a new one in the same family
 *   - presenting a token that has ALREADY been rotated means two parties hold tokens from
 *     one family, so the whole family is revoked and both are signed out
 *
 * The legitimate user then signs in again, which is a mild annoyance. The thief gets
 * nothing, and the revocation is the signal that something went wrong.
 */

import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import type { SessionUser } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { env } from '../../lib/env';
import { badRequest, unauthorized } from '../../lib/http';
import { clientIp, recordAudit, userAgentOf } from '../../lib/audit';
import {
  hashToken,
  newUuid,
  signAccessToken,
  signRefreshToken,
  ttlSeconds,
  verifyRefreshToken,
} from '../../lib/tokens';
import { type AuthContext, loadAuthContext } from '../../middleware/auth';

/**
 * One message for a wrong email and a wrong password alike. Saying "no such account"
 * turns the login form into a way to find out who banks here.
 */
const WRONG_CREDENTIALS = 'That email and password do not match';

export interface IssuedSession {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  longLived: boolean;
}

/**
 * Takes the context `requireAuth` already built rather than re-deriving it. The only
 * query is for the three profile fields the context does not carry.
 */
export const sessionUserFrom = async (ctx: AuthContext): Promise<SessionUser> => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: ctx.userId },
    select: { mobile: true, designation: true, avatarUrl: true },
  });

  return {
    id: ctx.userId,
    fullName: ctx.fullName,
    email: ctx.email,
    mobile: user.mobile,
    designation: user.designation,
    avatarUrl: user.avatarUrl,
    isSuperAdmin: ctx.isSuperAdmin,
    mustChangePassword: ctx.mustChangePassword,
    roles: ctx.roles,
    permissions: [...ctx.permissions],
    salespersonId: ctx.salespersonId,
  };
};

/** Mints a refresh row and its token together, so the row id and the jti always agree. */
const issueRefreshToken = async (params: {
  userId: string;
  tokenVersion: number;
  familyId: string;
  longLived: boolean;
  replacesTokenId?: string;
  req?: Request;
}) => {
  const tokenId = newUuid();
  const raw = signRefreshToken({
    userId: params.userId,
    tokenId,
    familyId: params.familyId,
    tokenVersion: params.tokenVersion,
    longLived: params.longLived,
  });

  const lifetime = ttlSeconds(params.longLived ? env.JWT_REFRESH_TTL_LONG : env.JWT_REFRESH_TTL);

  await prisma.refreshToken.create({
    data: {
      id: tokenId,
      userId: params.userId,
      tokenHash: hashToken(raw),
      familyId: params.familyId,
      expiresAt: new Date(Date.now() + lifetime * 1000),
      userAgent: userAgentOf(params.req),
      ipAddress: clientIp(params.req),
    },
  });

  if (params.replacesTokenId) {
    await prisma.refreshToken.update({
      where: { id: params.replacesTokenId },
      data: {
        revokedAt: new Date(),
        revokedReason: 'rotated',
        replacedByTokenId: tokenId,
      },
    });
  }

  return raw;
};

export const login = async (
  input: { email: string; password: string; rememberMe?: boolean },
  req?: Request,
): Promise<IssuedSession> => {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || user.deletedAt || !user.isActive) {
    await recordAudit({
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityLabel: email,
      actorEmail: email,
      newValues: { reason: 'no such active account' },
      req,
    });
    throw unauthorized(WRONG_CREDENTIALS);
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000));
    await recordAudit({
      organizationId: user.organizationId,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      entityLabel: user.email,
      actorId: user.id,
      actorEmail: user.email,
      newValues: { reason: 'locked out' },
      req,
    });
    throw unauthorized(
      `Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }

  if (user.status !== 'ACTIVE') {
    await recordAudit({
      organizationId: user.organizationId,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      entityLabel: user.email,
      actorId: user.id,
      actorEmail: user.email,
      newValues: { reason: `status ${user.status}` },
      req,
    });
    throw unauthorized('This account is not active. Ask an administrator.');
  }

  const matches = await bcrypt.compare(input.password, user.passwordHash);

  if (!matches) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= env.LOGIN_MAX_ATTEMPTS;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : null,
      },
    });

    await recordAudit({
      organizationId: user.organizationId,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      entityLabel: user.email,
      actorId: user.id,
      actorEmail: user.email,
      newValues: { reason: 'wrong password', attempt: attempts, lockedOut: lock },
      req,
    });

    if (lock) {
      throw unauthorized(
        `Too many wrong attempts. Try again in ${env.LOGIN_LOCK_MINUTES} minutes.`,
      );
    }
    throw unauthorized(WRONG_CREDENTIALS);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      lastLoginIp: clientIp(req),
    },
  });

  const longLived = Boolean(input.rememberMe);
  const refreshToken = await issueRefreshToken({
    userId: user.id,
    tokenVersion: user.tokenVersion,
    familyId: newUuid(),
    longLived,
    req,
  });

  const ctx = await loadAuthContext(user.id, user.tokenVersion);
  if (!ctx) throw unauthorized('Your account is not active');
  const sessionUser = await sessionUserFrom(ctx);

  await recordAudit({
    organizationId: user.organizationId,
    action: 'LOGIN',
    entityType: 'User',
    entityId: user.id,
    entityLabel: user.email,
    actorId: user.id,
    actorEmail: user.email,
    req,
  });

  return {
    user: sessionUser,
    accessToken: signAccessToken({
      userId: user.id,
      email: user.email,
      roles: sessionUser.roles,
      isSuperAdmin: user.isSuperAdmin,
      tokenVersion: user.tokenVersion,
    }),
    expiresIn: ttlSeconds(env.JWT_ACCESS_TTL),
    refreshToken,
    longLived,
  };
};

/** Signs out every live session for a user. Used on password change and reuse detection. */
const revokeAllForUser = (userId: string, reason: string) =>
  prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });

export const refresh = async (raw: string | undefined, req?: Request): Promise<IssuedSession> => {
  if (!raw) throw unauthorized('Please sign in');

  const payload = verifyRefreshToken(raw);
  if (!payload?.sub || !payload.jti) throw unauthorized('Please sign in again');

  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
  if (!row) throw unauthorized('Please sign in again');

  if (row.revokedAt) {
    /**
     * This token was already exchanged, and here it is again. Either it was stolen and the
     * thief is using it, or it was stolen and the real user just used it - there is no way
     * to tell which from here, so the whole family goes. Both parties sign in again; only
     * one of them can.
     */
    await prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'reuse detected' },
    });
    await recordAudit({
      action: 'LOGIN_FAILED',
      entityType: 'RefreshToken',
      entityId: row.id,
      actorId: row.userId,
      newValues: { reason: 'refresh token reuse - family revoked', familyId: row.familyId },
      req,
    });
    throw unauthorized('Your session was ended for security. Please sign in again.');
  }

  if (row.expiresAt <= new Date()) throw unauthorized('Your session has expired');

  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user || user.deletedAt || !user.isActive || user.status !== 'ACTIVE') {
    throw unauthorized('Your account is no longer active');
  }
  if (user.tokenVersion !== payload.tv) {
    throw unauthorized('Your session is no longer valid. Please sign in again.');
  }

  // Keep whatever lifetime this session was created with, rather than silently demoting a
  // "remember me" session to the short one on its first refresh.
  const longLived =
    row.expiresAt.getTime() - row.createdAt.getTime() >
    (ttlSeconds(env.JWT_REFRESH_TTL) + 60) * 1000;

  const refreshToken = await issueRefreshToken({
    userId: user.id,
    tokenVersion: user.tokenVersion,
    familyId: row.familyId,
    longLived,
    replacesTokenId: row.id,
    req,
  });

  const ctx = await loadAuthContext(user.id, user.tokenVersion);
  if (!ctx) throw unauthorized('Your account is no longer active');
  const sessionUser = await sessionUserFrom(ctx);

  return {
    user: sessionUser,
    accessToken: signAccessToken({
      userId: user.id,
      email: user.email,
      roles: sessionUser.roles,
      isSuperAdmin: user.isSuperAdmin,
      tokenVersion: user.tokenVersion,
    }),
    expiresIn: ttlSeconds(env.JWT_ACCESS_TTL),
    refreshToken,
    longLived,
  };
};

export const logout = async (raw: string | undefined, req?: Request): Promise<void> => {
  if (!raw) return;
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
  if (!row) return;

  // The family, not just this token: logging out on one device should not leave a
  // rotated-but-live token behind from the same session.
  await prisma.refreshToken.updateMany({
    where: { familyId: row.familyId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'logout' },
  });

  await recordAudit({
    action: 'LOGOUT',
    entityType: 'User',
    entityId: row.userId,
    actorId: row.userId,
    req,
  });
};

export const me = (ctx: AuthContext) => sessionUserFrom(ctx);

export const changePassword = async (
  userId: string,
  input: { currentPassword: string; newPassword: string },
  req?: Request,
): Promise<void> => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    throw badRequest('Your current password is not right', {
      currentPassword: 'That is not your current password',
    });
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await bcrypt.hash(input.newPassword, env.BCRYPT_ROUNDS),
      mustChangePassword: false,
      // Kills every access token already out there, including any a thief holds. This is
      // the whole reason tokenVersion exists.
      tokenVersion: { increment: 1 },
    },
  });

  await revokeAllForUser(userId, 'password changed');

  await recordAudit({
    organizationId: user.organizationId,
    action: 'PASSWORD_CHANGE',
    entityType: 'User',
    entityId: userId,
    entityLabel: user.email,
    actorId: userId,
    actorEmail: user.email,
    req,
  });
};
