import { Router } from 'express';
import { asyncHandler, badRequest, ok, okList } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import { notifySchema, saveConfigSchema, testMessageSchema } from './whatsapp.schema';
import { PLACEHOLDERS } from './whatsapp.templates';
import * as service from './whatsapp.service';

export const whatsappRouter = Router();

/**
 * `whatsapp:manage` guards everything that can read the configuration or spend the
 * agency's credits. The token sends messages as the agency's own WhatsApp number - not
 * something a salesperson needs to see, change, or spend.
 *
 * `whatsapp:view` is the lighter one: seeing what has gone out.
 */

whatsappRouter.get(
  '/placeholders',
  requirePermission('whatsapp:view'),
  asyncHandler(async (_req, res) => ok(res, PLACEHOLDERS)),
);

whatsappRouter.get(
  '/config',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) => ok(res, await service.getConfig(authOf(req)))),
);

whatsappRouter.put(
  '/config',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) =>
    ok(res, await service.saveConfig(authOf(req), saveConfigSchema.parse(req.body), req)),
  ),
);

/** Asks the gateway whether the number is linked and how many credits are left. */
whatsappRouter.get(
  '/status',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) => ok(res, await service.getStatus(authOf(req)))),
);

whatsappRouter.post(
  '/test',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) =>
    ok(res, await service.sendTest(authOf(req), testMessageSchema.parse(req.body), req)),
  ),
);

/** What a template produces for a real doctor, without queueing anything. */
whatsappRouter.get(
  '/preview',
  requirePermission('whatsapp:view'),
  asyncHandler(async (req, res) => {
    const id = typeof req.query.doctorSchemeId === 'string' ? req.query.doctorSchemeId : '';
    const kind = req.query.kind === 'ACHIEVED' ? 'ACHIEVED' : 'PROGRESS';
    if (!id) throw badRequest('Choose a doctor to preview against');
    return ok(res, await service.preview(authOf(req), id, kind));
  }),
);

/** Queues a progress or congratulations message for one doctor. */
whatsappRouter.post(
  '/notify',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) =>
    ok(res, await service.queueDoctorMessage(authOf(req), notifySchema.parse(req.body), req)),
  ),
);

whatsappRouter.get(
  '/messages',
  requirePermission('whatsapp:view'),
  asyncHandler(async (req, res) => {
    const { items, pagination } = await service.listMessages(authOf(req), req);
    return okList(res, items, pagination);
  }),
);

whatsappRouter.post(
  '/messages/:id/resend',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) => ok(res, await service.resend(authOf(req), req.params.id, req))),
);

whatsappRouter.post(
  '/messages/:id/cancel',
  requirePermission('whatsapp:manage'),
  asyncHandler(async (req, res) => ok(res, await service.cancel(authOf(req), req.params.id, req))),
);
