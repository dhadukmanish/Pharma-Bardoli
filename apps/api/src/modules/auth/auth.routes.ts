import { Router } from 'express';
import { asyncHandler } from '../../lib/http';
import { requireAuth } from '../../middleware/auth';
import * as controller from './auth.controller';

export const authRouter = Router();

// Open: these are how someone gets a session in the first place.
authRouter.post('/login', asyncHandler(controller.postLogin));
authRouter.post('/refresh', asyncHandler(controller.postRefresh));
authRouter.post('/logout', asyncHandler(controller.postLogout));

authRouter.get('/me', requireAuth, asyncHandler(controller.getMe));

/**
 * Authenticated but NOT behind `blockUntilPasswordChanged` - an account created with a
 * one-time password has to be able to reach exactly this one route.
 */
authRouter.post('/change-password', requireAuth, asyncHandler(controller.postChangePassword));
