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

  // Feature routers are mounted here as the phases land:
  //   secure.use('/settings', ...)            phase 8
  //   secure.use('/whatsapp', ...)            phase 8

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
