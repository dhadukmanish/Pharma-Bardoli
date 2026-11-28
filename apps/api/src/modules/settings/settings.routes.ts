import { Router } from 'express';
import multer from 'multer';
import { asyncHandler, ok } from '../../lib/http';
import { authOf, requirePermission } from '../../middleware/auth';
import { companyInput, salesSettingsInput } from './settings.schema';
import * as service from './settings.service';

export const settingsRouter = Router();

/**
 * In memory, not to disk: the service checks the type and size before anything is written,
 * so a refused upload never leaves a file behind. 2 MB is the ceiling a logo needs and it
 * is also what the service enforces - this limit just stops a huge body being read at all.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

/**
 * Branding is **public** - mounted outside the `secure` router in server.ts.
 *
 * It has to be: the sign-in page shows the agency's name and logo, and nobody is signed in
 * yet. It returns only the name, the logo URL and the city, which are on the sign-in page
 * by design; the logo file itself is already served unauthenticated from /uploads for the
 * same reason. Nothing here is a secret, and there is one organisation, so no id is taken
 * or needed.
 *
 * Do NOT add anything else to this response. If a field would not be printed on a poster,
 * it belongs on `/settings/company` behind a permission.
 */
export const publicSettingsRouter = Router();

publicSettingsRouter.get(
  '/branding',
  asyncHandler(async (_req, res) => ok(res, await service.getPublicBranding())),
);

settingsRouter.get(
  '/company',
  requirePermission('company_settings:view'),
  asyncHandler(async (req, res) => ok(res, await service.getCompany(authOf(req)))),
);

settingsRouter.put(
  '/company',
  requirePermission('company_settings:update'),
  asyncHandler(async (req, res) =>
    ok(res, await service.saveCompany(authOf(req), companyInput.parse(req.body), req)),
  ),
);

settingsRouter.post(
  '/logo',
  requirePermission('company_settings:update'),
  upload.single('logo'),
  asyncHandler(async (req, res) => ok(res, await service.saveLogo(authOf(req), req.file, req))),
);

settingsRouter.delete(
  '/logo',
  requirePermission('company_settings:update'),
  asyncHandler(async (req, res) => ok(res, await service.removeLogo(authOf(req), req))),
);

settingsRouter.get(
  '/sales',
  requirePermission('company_settings:view'),
  asyncHandler(async (req, res) => ok(res, await service.getSalesSettings(authOf(req)))),
);

settingsRouter.put(
  '/sales',
  /**
   * `manage`, not `update`: the invoice prefix changes how every future document is
   * numbered, which is a different weight of decision from correcting the agency's phone
   * number.
   */
  requirePermission('company_settings:manage'),
  asyncHandler(async (req, res) =>
    ok(res, await service.saveSalesSettings(authOf(req), salesSettingsInput.parse(req.body), req)),
  ),
);
