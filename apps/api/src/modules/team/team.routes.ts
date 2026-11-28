import { Router } from 'express';
import { asyncHandler, ok, okList } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import {
  createUserInput,
  resetPasswordInput,
  roleInput,
  rolePermissionsInput,
  updateUserInput,
} from './team.schema';
import * as users from './users.service';
import * as roles from './roles.service';

// ---------------------------------------------------------------- users

export const userRouter = Router();

/** The roles that may be handed out, for the user form. */
userRouter.get(
  '/roles',
  requirePermission('users:view'),
  asyncHandler(async (req, res) => ok(res, await users.assignableRoles(authOf(req)))),
);

userRouter.get(
  '/',
  requirePermission('users:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await users.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

userRouter.get(
  '/:id',
  requirePermission('users:view'),
  asyncHandler(async (req, res) => ok(res, await users.get(authOf(req), req.params.id))),
);

userRouter.post(
  '/',
  requirePermission('users:create'),
  asyncHandler(async (req, res) =>
    ok(res, await users.create(authOf(req), createUserInput.parse(req.body), req), 201),
  ),
);

userRouter.put(
  '/:id',
  requirePermission('users:update'),
  asyncHandler(async (req, res) =>
    ok(res, await users.update(authOf(req), req.params.id, updateUserInput.parse(req.body), req)),
  ),
);

/**
 * Deactivating rather than deleting. An account is referenced by every audit row it ever
 * caused, and `createdById` on the records it entered - removing it would either orphan
 * those or take them with it.
 */
userRouter.post(
  '/:id/deactivate',
  requirePermission('users:delete'),
  asyncHandler(async (req, res) => ok(res, await users.setActive(authOf(req), req.params.id, false, req))),
);

userRouter.post(
  '/:id/activate',
  requirePermission('users:update'),
  asyncHandler(async (req, res) => ok(res, await users.setActive(authOf(req), req.params.id, true, req))),
);

userRouter.post(
  '/:id/reset-password',
  requirePermission('users:update'),
  asyncHandler(async (req, res) =>
    ok(res, await users.resetPassword(authOf(req), req.params.id, resetPasswordInput.parse(req.body), req)),
  ),
);

userRouter.post(
  '/:id/unlock',
  requirePermission('users:update'),
  asyncHandler(async (req, res) => ok(res, await users.unlock(authOf(req), req.params.id, req))),
);

// ---------------------------------------------------------------- roles

export const roleRouter = Router();

/** Every permission there is, grouped by module - the columns of the matrix. */
roleRouter.get(
  '/permissions',
  requirePermission('roles:view'),
  asyncHandler(async (_req, res) => ok(res, await users.permissionCatalog())),
);

roleRouter.get(
  '/',
  requirePermission('roles:view'),
  asyncHandler(async (req, res) => ok(res, await roles.list(authOf(req)))),
);

roleRouter.post(
  '/',
  requirePermission('roles:create'),
  asyncHandler(async (req, res) =>
    ok(res, await roles.create(authOf(req), roleInput.parse(req.body), req), 201),
  ),
);

roleRouter.put(
  '/:id',
  requirePermission('roles:update'),
  asyncHandler(async (req, res) =>
    ok(res, await roles.update(authOf(req), req.params.id, roleInput.parse(req.body), req)),
  ),
);

roleRouter.put(
  '/:id/permissions',
  requirePermission('roles:update'),
  asyncHandler(async (req, res) =>
    ok(
      res,
      await roles.setPermissions(authOf(req), req.params.id, rolePermissionsInput.parse(req.body), req),
    ),
  ),
);

roleRouter.delete(
  '/:id',
  requirePermission('roles:delete'),
  asyncHandler(async (req, res) => ok(res, await roles.remove(authOf(req), req.params.id, req))),
);
