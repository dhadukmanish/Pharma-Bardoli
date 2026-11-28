import { Router } from 'express';
import { asyncHandler, badRequest, ok } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import { saveSaleInput } from './sales.schema';
import * as service from './sales.service';

export const salesRouter = Router();

/**
 * Whether an invoice on this date would count toward the doctor's scheme. Asked as the
 * doctor is picked, so the agency is told before they type the lines rather than after.
 */
salesRouter.get(
  '/scheme-fit',
  requirePermission('sales:view'),
  asyncHandler(async (req, res) => {
    const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : '';
    const date = typeof req.query.invoiceDate === 'string' ? req.query.invoiceDate : '';
    if (!doctorId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw badRequest('A doctor and an invoice date are needed');
    }
    return ok(res, await service.schemeFit(authOf(req), doctorId, date));
  }),
);

salesRouter.get(
  '/',
  requirePermission('sales:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination, filteredTotal } = await service.list(authOf(req), req);
    // Not `okList`: the ledger carries the total across everything the filter matches,
    // which does not fit the plain list envelope.
    return ok(res, { items, pagination, filteredTotal });
  }),
);

salesRouter.get(
  '/:id',
  requirePermission('sales:view'),
  asyncHandler(async (req, res) => ok(res, await service.get(authOf(req), req.params.id))),
);

salesRouter.post(
  '/',
  requirePermission('sales:create'),
  asyncHandler(async (req, res) =>
    ok(res, await service.create(authOf(req), saveSaleInput.parse(req.body), req), 201),
  ),
);

salesRouter.put(
  '/:id',
  requirePermission('sales:update'),
  asyncHandler(async (req, res) =>
    ok(res, await service.update(authOf(req), req.params.id, saveSaleInput.parse(req.body), req)),
  ),
);

salesRouter.delete(
  '/:id',
  requirePermission('sales:delete'),
  asyncHandler(async (req, res) => ok(res, await service.remove(authOf(req), req.params.id, req))),
);
