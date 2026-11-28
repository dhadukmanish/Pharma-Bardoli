import { Router } from 'express';
import { asyncHandler, ok, okList } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import { joinInput, updateJoinInput } from './doctorSchemes.schema';
import * as service from './doctorSchemes.service';

export const doctorSchemeRouter = Router();

doctorSchemeRouter.get(
  '/summary',
  requirePermission('doctor_schemes:view'),
  asyncHandler(async (req, res) => ok(res, await service.summary(authOf(req)))),
);

/** Doctors with no active scheme - what the join form offers first. */
doctorSchemeRouter.get(
  '/unjoined',
  requirePermission('doctor_schemes:view'),
  asyncHandler(async (req, res) => ok(res, await service.unjoinedDoctors(authOf(req)))),
);

doctorSchemeRouter.get(
  '/',
  requirePermission('doctor_schemes:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await service.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

doctorSchemeRouter.get(
  '/:id',
  requirePermission('doctor_schemes:view'),
  asyncHandler(async (req, res) => ok(res, await service.get(authOf(req), req.params.id))),
);

/**
 * `assign` rather than `create`: joining a doctor to a scheme is given to field staff
 * freely, while editing the scheme itself is not. See the catalog in packages/types.
 */
doctorSchemeRouter.post(
  '/',
  requirePermission('doctor_schemes:assign'),
  asyncHandler(async (req, res) =>
    ok(res, await service.join(authOf(req), joinInput.parse(req.body), req), 201),
  ),
);

doctorSchemeRouter.put(
  '/:id',
  requirePermission('doctor_schemes:update'),
  asyncHandler(async (req, res) =>
    ok(res, await service.update(authOf(req), req.params.id, updateJoinInput.parse(req.body), req)),
  ),
);

doctorSchemeRouter.delete(
  '/:id',
  requirePermission('doctor_schemes:delete'),
  asyncHandler(async (req, res) => ok(res, await service.remove(authOf(req), req.params.id, req))),
);
