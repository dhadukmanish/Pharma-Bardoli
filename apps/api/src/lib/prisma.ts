import { PrismaClient } from '@prisma/client';
import { isProd } from './env';

/**
 * One client for the process. `tsx watch` reloads this module on every save, so in
 * development it is cached on globalThis - otherwise each reload opens another pool and
 * Postgres runs out of connections after an afternoon's work.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProd ? ['warn', 'error'] : ['warn', 'error'],
  });

if (!isProd) globalForPrisma.prisma = prisma;
