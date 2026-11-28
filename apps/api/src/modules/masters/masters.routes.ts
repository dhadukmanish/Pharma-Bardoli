/**
 * The four master routers.
 *
 * These mount on `secure` in server.ts, which has already applied `requireAuth` and
 * `blockUntilPasswordChanged` - so each route here adds only its own permission.
 *
 * `/options` is separated from `/` on purpose: the pickers on the sales and join screens
 * need the whole list, unpaginated and cheap, and a salesperson holds `:view` for them
 * without holding anything else.
 */

import { Router } from 'express';
import { asyncHandler, ok, okList } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { authOf } from '../../middleware/auth';
import * as salespersons from './salespersons.service';
import * as doctors from './doctors.service';
import * as schemes from './schemes.service';
import * as medicines from './medicines.service';
import { doctorInput, medicineInput, salespersonInput, schemeInput } from './masters.schema';

// ---------------------------------------------------------------- salespersons

export const salespersonRouter = Router();

salespersonRouter.get(
  '/options',
  requirePermission('salespersons:view'),
  asyncHandler(async (req, res) => ok(res, await salespersons.options(authOf(req)))),
);

salespersonRouter.get(
  '/',
  requirePermission('salespersons:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await salespersons.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

salespersonRouter.get(
  '/:id',
  requirePermission('salespersons:view'),
  asyncHandler(async (req, res) => ok(res, await salespersons.get(authOf(req), req.params.id))),
);

salespersonRouter.post(
  '/',
  requirePermission('salespersons:create'),
  asyncHandler(async (req, res) =>
    ok(res, await salespersons.create(authOf(req), salespersonInput.parse(req.body), req), 201),
  ),
);

salespersonRouter.put(
  '/:id',
  requirePermission('salespersons:update'),
  asyncHandler(async (req, res) =>
    ok(res, await salespersons.update(authOf(req), req.params.id, salespersonInput.parse(req.body), req)),
  ),
);

salespersonRouter.delete(
  '/:id',
  requirePermission('salespersons:delete'),
  asyncHandler(async (req, res) => {
    await salespersons.remove(authOf(req), req.params.id, req);
    return ok(res, { removed: true });
  }),
);

// ---------------------------------------------------------------- doctors

export const doctorRouter = Router();

doctorRouter.get(
  '/options',
  requirePermission('doctors:view'),
  asyncHandler(async (req, res) => ok(res, await doctors.options(authOf(req)))),
);

doctorRouter.get(
  '/',
  requirePermission('doctors:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await doctors.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

doctorRouter.get(
  '/:id',
  requirePermission('doctors:view'),
  asyncHandler(async (req, res) => ok(res, await doctors.get(authOf(req), req.params.id))),
);

doctorRouter.post(
  '/',
  requirePermission('doctors:create'),
  asyncHandler(async (req, res) =>
    ok(res, await doctors.create(authOf(req), doctorInput.parse(req.body), req), 201),
  ),
);

doctorRouter.put(
  '/:id',
  requirePermission('doctors:update'),
  asyncHandler(async (req, res) =>
    ok(res, await doctors.update(authOf(req), req.params.id, doctorInput.parse(req.body), req)),
  ),
);

doctorRouter.delete(
  '/:id',
  requirePermission('doctors:delete'),
  asyncHandler(async (req, res) => {
    await doctors.remove(authOf(req), req.params.id, req);
    return ok(res, { removed: true });
  }),
);

// ---------------------------------------------------------------- schemes

export const schemeRouter = Router();

schemeRouter.get(
  '/options',
  requirePermission('schemes:view'),
  asyncHandler(async (req, res) => ok(res, await schemes.options(authOf(req)))),
);

schemeRouter.get(
  '/',
  requirePermission('schemes:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await schemes.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

schemeRouter.get(
  '/:id',
  requirePermission('schemes:view'),
  asyncHandler(async (req, res) => ok(res, await schemes.get(authOf(req), req.params.id))),
);

schemeRouter.post(
  '/',
  requirePermission('schemes:create'),
  asyncHandler(async (req, res) =>
    ok(res, await schemes.create(authOf(req), schemeInput.parse(req.body), req), 201),
  ),
);

schemeRouter.put(
  '/:id',
  requirePermission('schemes:update'),
  asyncHandler(async (req, res) =>
    ok(res, await schemes.update(authOf(req), req.params.id, schemeInput.parse(req.body), req)),
  ),
);

schemeRouter.delete(
  '/:id',
  requirePermission('schemes:delete'),
  asyncHandler(async (req, res) => {
    await schemes.remove(authOf(req), req.params.id, req);
    return ok(res, { removed: true });
  }),
);

// ---------------------------------------------------------------- medicines

export const medicineRouter = Router();

medicineRouter.get(
  '/options',
  requirePermission('medicines:view'),
  asyncHandler(async (req, res) => ok(res, await medicines.options(authOf(req)))),
);

medicineRouter.get(
  '/',
  requirePermission('medicines:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await medicines.list(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

medicineRouter.get(
  '/:id',
  requirePermission('medicines:view'),
  asyncHandler(async (req, res) => ok(res, await medicines.get(authOf(req), req.params.id))),
);

medicineRouter.post(
  '/',
  requirePermission('medicines:create'),
  asyncHandler(async (req, res) =>
    ok(res, await medicines.create(authOf(req), medicineInput.parse(req.body), req), 201),
  ),
);

medicineRouter.put(
  '/:id',
  requirePermission('medicines:update'),
  asyncHandler(async (req, res) =>
    ok(res, await medicines.update(authOf(req), req.params.id, medicineInput.parse(req.body), req)),
  ),
);

medicineRouter.delete(
  '/:id',
  requirePermission('medicines:delete'),
  asyncHandler(async (req, res) => ok(res, await medicines.remove(authOf(req), req.params.id, req))),
);
