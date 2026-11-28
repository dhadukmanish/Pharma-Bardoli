/**
 * Signing and verifying the two tokens, and the hashing the refresh table relies on.
 *
 * The split: a short-lived access token the browser holds in memory and sends as a Bearer
 * header, and a long-lived refresh token that lives only in an httpOnly cookie. The access
 * token is never written to localStorage - anything that can read localStorage can read a
 * token out of it, and an XSS bug then becomes a stolen session rather than a bad afternoon.
 */

import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AccessTokenPayload, RefreshTokenPayload } from '@bpa/types';
import { env } from './env';

/**
 * The refresh table stores only this, never the token itself. A leaked database dump
 * therefore cannot be used to sign in - sha256 with no salt is right here precisely
 * because the input is 200+ bits of signed randomness, not a human's password.
 */
export const hashToken = (raw: string): string =>
  crypto.createHash('sha256').update(raw).digest('hex');

export const newUuid = (): string => crypto.randomUUID();

export interface AccessTokenInput {
  userId: string;
  email: string;
  roles: string[];
  isSuperAdmin: boolean;
  tokenVersion: number;
}

export const signAccessToken = ({
  userId,
  email,
  roles,
  isSuperAdmin,
  tokenVersion,
}: AccessTokenInput): string =>
  jwt.sign({ sub: userId, email, roles, isSuperAdmin, tv: tokenVersion }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    issuer: env.JWT_ISSUER,
  });

export interface RefreshTokenInput {
  userId: string;
  /** The `RefreshToken` row's id. Generated before signing, so the two always agree. */
  tokenId: string;
  familyId: string;
  tokenVersion: number;
  /** "Remember me" asks for the long lifetime. */
  longLived?: boolean;
}

export const signRefreshToken = ({
  userId,
  tokenId,
  familyId,
  tokenVersion,
  longLived,
}: RefreshTokenInput): string =>
  jwt.sign({ sub: userId, jti: tokenId, fam: familyId, tv: tokenVersion }, env.JWT_REFRESH_SECRET, {
    expiresIn: (longLived
      ? env.JWT_REFRESH_TTL_LONG
      : env.JWT_REFRESH_TTL) as jwt.SignOptions['expiresIn'],
    issuer: env.JWT_ISSUER,
  });

/** Null rather than throwing: an expired or forged token is an ordinary 401, not a fault. */
export const verifyAccessToken = (raw: string): AccessTokenPayload | null => {
  try {
    return jwt.verify(raw, env.JWT_ACCESS_SECRET, {
      issuer: env.JWT_ISSUER,
    }) as AccessTokenPayload;
  } catch {
    return null;
  }
};

export const verifyRefreshToken = (raw: string): RefreshTokenPayload | null => {
  try {
    return jwt.verify(raw, env.JWT_REFRESH_SECRET, {
      issuer: env.JWT_ISSUER,
    }) as RefreshTokenPayload;
  } catch {
    return null;
  }
};

/** Seconds in a `15m` / `7d` / `30d` string, for cookie maxAge and the client's refresh timer. */
export const ttlSeconds = (ttl: string): number => {
  const match = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (!match) return 0;
  const n = Number(match[1]);
  const unit = match[2];
  const per: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return n * (per[unit as keyof typeof per] ?? 0);
};

export const REFRESH_COOKIE = 'bpa_rt';

export const refreshCookieOptions = (longLived?: boolean) => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  // 'lax' and not 'strict': the panel is its own origin and a stricter setting breaks the
  // first request after following a link into it, which is how people arrive.
  sameSite: 'lax' as const,
  path: '/',
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  maxAge: ttlSeconds(longLived ? env.JWT_REFRESH_TTL_LONG : env.JWT_REFRESH_TTL) * 1000,
});

/** Same attributes minus maxAge - a cookie is only cleared by a matching path and domain. */
export const clearRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'lax' as const,
  path: '/',
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});
