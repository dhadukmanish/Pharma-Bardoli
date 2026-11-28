import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { ZodError } from 'zod';
import { env, isProd } from './lib/env';
import { HttpError } from './lib/http';
import { prisma } from './lib/prisma';
import { authRouter } from './modules/auth/auth.routes';
import { blockUntilPasswordChanged, requireAuth } from './middleware/auth';
import {
  doctorRouter,
  medicineRouter,
  salespersonRouter,
  schemeRouter,
} from './modules/masters/masters.routes';
import { doctorSchemeRouter } from './modules/doctor-schemes/doctorSchemes.routes';
import { salesRouter } from './modules/sales/sales.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { publicSettingsRouter, settingsRouter } from './modules/settings/settings.routes';
import { whatsappRouter } from './modules/whatsapp/whatsapp.routes';
import { roleRouter, userRouter } from './modules/team/team.routes';
import { exportRouter } from './modules/exports/exports.routes';

export const createServer = () => {
  const app = express();

  // How many proxies are in front. See the note in lib/env.ts - this and nginx have to
  // agree or every visitor shares one IP address.
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: env.WEB_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  /**
   * Uploaded files - today just the logo.
   *
   * Served WITHOUT authentication, deliberately: the logo is on the login page, before
   * anyone has signed in, and in production the WhatsApp gateway fetches media from this
   * same path with no session of its own. `express.static` will not serve outside its
   * root, so a `..` in the URL cannot reach the rest of the disk.
   *
   * nginx proxies /uploads/ to this app rather than serving the directory itself, so the
   * two cannot disagree about where the files are.
   */
  app.use(
    '/uploads',
    express.static(env.UPLOADS_DIR, {
      index: false,
      dotfiles: 'deny',
      maxAge: isProd ? '7d' : 0,
      // A logo that changes keeps its URL only until the next upload, which gets a new
      // uuid - so a long cache is safe and a stale logo is not possible.
      fallthrough: false,
    }),
  );

  const api = express.Router();

  /**
   * Health. `release.sh` curls this after starting the process, so it must answer without
   * authentication and must actually touch the database - a process that is listening but
   * cannot reach Postgres is not healthy, and saying so here saves finding out later.
   */
  api.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        success: true,
        data: { status: 'ok', database: 'up', env: env.NODE_ENV, time: new Date().toISOString() },
      });
    } catch {
      res.status(503).json({
        success: false,
        error: { message: 'The database is not reachable', code: 'DB_DOWN' },
      });
    }
  });

  // Open, because these are how a session is obtained in the first place. /auth/me and
  // /auth/change-password apply `requireAuth` themselves, and change-password is
  // deliberately NOT behind the password gate below - it is the way through it.
  api.use('/auth', authRouter);

  // Public, deliberately: the sign-in page needs the agency name and logo before anyone
  // has signed in. See the note on the router for what may and may not go in it.
  api.use('/settings', publicSettingsRouter);

  /**
   * Everything else hangs off here, and that is the point: `requireAuth` and
   * `blockUntilPasswordChanged` are applied once, to the parent, so a feature router
   * cannot be mounted without them.
   *
   * The alternative - each router repeating both - works right up until one of them
   * forgets, and the one that forgets is a route reachable with a temporary password that
   * somebody else chose. Mount feature routers HERE, not on `api`, and let them add only
   * their own `requirePermission(...)`.
   */
  const secure = express.Router();
  secure.use(requireAuth, blockUntilPasswordChanged);

  secure.use('/salespersons', salespersonRouter);
  secure.use('/doctors', doctorRouter);
  secure.use('/schemes', schemeRouter);
  secure.use('/medicines', medicineRouter);
  secure.use('/doctor-schemes', doctorSchemeRouter);
  secure.use('/sales', salesRouter);
  secure.use('/dashboard', dashboardRouter);
  secure.use('/settings', settingsRouter);
  secure.use('/whatsapp', whatsappRouter);
  secure.use('/users', userRouter);
  secure.use('/roles', roleRouter);
  secure.use('/exports', exportRouter);

  api.use(secure);

  app.use(env.API_PREFIX, api);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { message: `No route for ${req.method} ${req.path}`, code: 'NOT_FOUND' },
    });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof HttpError) {
        return res.status(err.status).json({
          success: false,
          error: { message: err.message, code: err.code, fields: err.fields },
        });
      }

      // A zod failure is the user's input, not a server fault: answer 422 with the
      // per-field messages the form needs rather than a blanket 500.
      if (err instanceof ZodError) {
        const fields: Record<string, string> = {};
        for (const issue of err.issues) {
          const key = issue.path.join('.') || '_';
          if (!fields[key]) fields[key] = issue.message;
        }
        return res.status(422).json({
          success: false,
          error: { message: 'Please check the highlighted fields', code: 'UNPROCESSABLE', fields },
        });
      }

      console.error('[api] unhandled', err);
      return res.status(500).json({
        success: false,
        error: {
          message: isProd ? 'Something went wrong on our side' : String(err),
          code: 'INTERNAL',
        },
      });
    },
  );

  return app;
};
