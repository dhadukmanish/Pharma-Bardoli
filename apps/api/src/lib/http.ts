/**
 * The response envelope and the error type, in one place so no route invents its own.
 * The web client's api-client reads exactly these shapes.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { PaginationMeta } from '@bpa/types';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new HttpError(400, message, 'BAD_REQUEST', fields);
export const unauthorized = (message = 'Please sign in again') =>
  new HttpError(401, message, 'UNAUTHORIZED');
export const forbidden = (message = 'You do not have access to this') =>
  new HttpError(403, message, 'FORBIDDEN');
export const notFound = (message = 'Not found') => new HttpError(404, message, 'NOT_FOUND');
export const conflict = (message: string) => new HttpError(409, message, 'CONFLICT');
export const unprocessable = (message: string, fields?: Record<string, string>) =>
  new HttpError(422, message, 'UNPROCESSABLE', fields);

export const ok = <T>(res: Response, data: T, status = 200) =>
  res.status(status).json({ success: true, data });

export const okList = <T>(res: Response, items: T[], pagination: PaginationMeta) =>
  res.json({ success: true, data: { items, pagination } });

/**
 * Wraps an async handler so a rejected promise reaches the error middleware. Express 4
 * does not do this itself: without it, a thrown error inside an async route hangs the
 * request instead of answering it.
 */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
