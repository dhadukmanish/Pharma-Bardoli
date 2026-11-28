import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import {
  REFRESH_COOKIE,
  clearRefreshCookieOptions,
  refreshCookieOptions,
} from '../../lib/tokens';
import { authOf } from '../../middleware/auth';
import { changePasswordSchema, loginSchema } from './auth.schema';
import * as service from './auth.service';

/**
 * The refresh token is set as an httpOnly cookie and never returned in the body, so the
 * panel's JavaScript cannot read it. The access token IS returned in the body, and the
 * panel keeps it in memory only.
 */
const issue = (res: Response, session: service.IssuedSession) => {
  res.cookie(REFRESH_COOKIE, session.refreshToken, refreshCookieOptions(session.longLived));
  return ok(res, {
    user: session.user,
    accessToken: session.accessToken,
    expiresIn: session.expiresIn,
  });
};

export const postLogin = async (req: Request, res: Response) => {
  const input = loginSchema.parse(req.body);
  const session = await service.login(input, req);
  return issue(res, session);
};

export const postRefresh = async (req: Request, res: Response) => {
  const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  try {
    const session = await service.refresh(raw, req);
    return issue(res, session);
  } catch (err) {
    // A dead session must not leave its cookie behind, or the panel retries the same
    // failing refresh on every load.
    res.clearCookie(REFRESH_COOKIE, clearRefreshCookieOptions());
    throw err;
  }
};

export const postLogout = async (req: Request, res: Response) => {
  await service.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined, req);
  res.clearCookie(REFRESH_COOKIE, clearRefreshCookieOptions());
  return ok(res, { signedOut: true });
};

/**
 * `requireAuth` has already loaded the user and compared the token's version against the
 * row, so its context is authoritative - there is nothing left to re-derive here.
 */
export const getMe = async (req: Request, res: Response) => {
  const user = await service.me(authOf(req));
  return ok(res, { user });
};

export const postChangePassword = async (req: Request, res: Response) => {
  const auth = authOf(req);
  const input = changePasswordSchema.parse(req.body);
  await service.changePassword(auth.userId, input, req);

  // Every refresh token was just revoked, so the cookie is dead too. Clearing it makes
  // the panel sign in again rather than discovering that on its next refresh.
  res.clearCookie(REFRESH_COOKIE, clearRefreshCookieOptions());
  return ok(res, { changed: true });
};
