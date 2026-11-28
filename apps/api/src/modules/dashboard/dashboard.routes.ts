import { Router } from 'express';
import { asyncHandler, ok } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import * as service from './dashboard.service';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/',
  requirePermission('dashboard:view'),
  asyncHandler(async (req, res) => ok(res, await service.summary(authOf(req), req))),
);
