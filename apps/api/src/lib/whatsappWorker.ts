/**
 * Drains the WhatsApp outbox.
 *
 * Runs INSIDE the API process on a timer. That is why `deploy/ecosystem.config.cjs` must
 * stay at one pm2 instance in fork mode: two processes would be two workers reading the
 * same PENDING rows, and every doctor would get the message twice. If this app ever needs
 * more than one process, the worker has to come out of it first.
 *
 * Failures back off rather than hammering a gateway that is already struggling, and a
 * message that has failed enough times stops being retried and waits for someone to look
 * at it in Settings → WhatsApp.
 */

import { prisma } from './prisma';
import * as client from '../modules/whatsapp/whatsapp.client';
import { liveConfigFor } from '../modules/whatsapp/whatsapp.service';

const TICK_MS = 20_000;
const BATCH = 5;
const MAX_ATTEMPTS = 4;

/** 1, 5, 25 minutes. Long enough to outlast a brief outage, short enough to still be today. */
const backoffMinutes = (attempts: number) => Math.min(25, 5 ** Math.max(0, attempts - 1));

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

const drainOnce = async () => {
  const due = await prisma.whatsappMessage.findMany({
    where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
    orderBy: { nextAttemptAt: 'asc' },
    take: BATCH,
  });
  if (due.length === 0) return;

  // Grouped by organisation so the config is read once per tenant, not once per message.
  const configs = new Map<string, Awaited<ReturnType<typeof liveConfigFor>>>();

  for (const row of due) {
    let cfg = configs.get(row.organizationId);
    if (cfg === undefined) {
      cfg = await liveConfigFor(row.organizationId);
      configs.set(row.organizationId, cfg);
    }

    if (!cfg) {
      // Switched off, or the token is gone. Not a send failure - leave it PENDING and
      // push it out, so turning WhatsApp back on delivers what is waiting.
      await prisma.whatsappMessage.update({
        where: { id: row.id },
        data: {
          nextAttemptAt: new Date(Date.now() + 10 * 60_000),
          error: 'WhatsApp is switched off in Settings',
        },
      });
      continue;
    }

    const attempts = row.attempts + 1;
    const reply = await client.sendMessage(cfg, row.toNumber, row.message, row.mediaUrl);

    if (reply.ok) {
      await prisma.whatsappMessage.update({
        where: { id: row.id },
        data: {
          status: 'SENT',
          attempts,
          sentAt: new Date(),
          error: null,
          providerMessageId: typeof reply.id === 'string' ? reply.id : null,
        },
      });
      continue;
    }

    const giveUp = attempts >= MAX_ATTEMPTS;
    await prisma.whatsappMessage.update({
      where: { id: row.id },
      data: {
        status: giveUp ? 'FAILED' : 'PENDING',
        attempts,
        nextAttemptAt: giveUp
          ? row.nextAttemptAt
          : new Date(Date.now() + backoffMinutes(attempts) * 60_000),
        error: reply.error ?? 'The gateway refused it',
      },
    });

    if (giveUp) {
      console.error(
        `[whatsapp] gave up on ${row.id} to ${row.toNumber} after ${attempts} attempts: ${reply.error}`,
      );
    }
  }
};

export const startWhatsappWorker = () => {
  if (timer) return;

  timer = setInterval(() => {
    // One tick at a time. A slow gateway must not stack ticks on top of each other and
    // end up sending the same row twice.
    if (running) return;
    running = true;
    void drainOnce()
      .catch((err) => console.error('[whatsapp] worker tick failed', err))
      .finally(() => {
        running = false;
      });
  }, TICK_MS);

  // Never hold the process open on its own account - pm2 reloads have to be able to end.
  timer.unref();
  console.log(`[whatsapp] outbox worker started (every ${TICK_MS / 1000}s)`);
};

export const stopWhatsappWorker = () => {
  if (timer) clearInterval(timer);
  timer = undefined;
};
