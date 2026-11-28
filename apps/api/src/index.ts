import { env } from './lib/env';
import { prisma } from './lib/prisma';
import { createServer } from './server';
import { startWhatsappWorker, stopWhatsappWorker } from './lib/whatsappWorker';

const app = createServer();

const server = app.listen(env.PORT, () => {
  console.log(`[api] Bardoli Pharma CRM listening on http://127.0.0.1:${env.PORT}${env.API_PREFIX}`);
  console.log(`[api] env ${env.NODE_ENV}, trust proxy ${env.TRUST_PROXY}, web origin ${env.WEB_ORIGIN}`);

  /**
   * The WhatsApp outbox worker lives in this process. That is why pm2 must run exactly one
   * instance in fork mode - two processes would be two workers draining the same rows and
   * every doctor would get the message twice.
   */
  startWhatsappWorker();
});

/**
 * Finish the requests already in flight, then let go of the pool. pm2 sends SIGINT on a
 * reload, and without this a release can cut a sale off halfway through being saved.
 */
const shutdown = (signal: string) => {
  console.log(`[api] ${signal} - closing`);
  // Stop taking new messages off the queue before the pool goes; a half-sent row would
  // otherwise be retried, and the doctor would get it twice.
  stopWhatsappWorker();
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  // If something is holding a connection open, do not hang the deploy forever.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
