/**
 * Settings → WhatsApp: the number messages are sent from, the token that lets this app
 * send through it, and the words that go out.
 *
 * The token is typed into the panel and kept **encrypted** in the `settings` table, never
 * in a file. That is deliberate: the agency changes the number and the token themselves
 * without anyone editing `.env` and restarting the API, and a copy of the database on its
 * own does not reveal it.
 *
 * Nothing here sends directly. A trigger writes a row to the `WhatsappMessage` outbox and
 * the worker drains it, so a gateway that is down delays a message instead of losing it or
 * failing the save that caused it.
 *
 * Ported from LiveConsole Quote. The gateway's shape, the sealing, the outbox and the
 * dedupe key are all proven there - keep them.
 */

import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { formatINR } from '@bpa/shared';
import { prisma } from '../../lib/prisma';
import { env } from '../../lib/env';
import { badRequest, notFound } from '../../lib/http';
import { recordAudit } from '../../lib/audit';
import { seal, unseal } from '../../lib/secretBox';
import { parseListQuery, paginate } from '../../lib/list';
import type { AuthContext } from '../../middleware/auth';
import { salesTotalsFor } from '../progress/progress.service';
import * as client from './whatsapp.client';
import {
  DEFAULT_ACHIEVED_TEMPLATE,
  DEFAULT_PROGRESS_TEMPLATE,
  DEFAULT_SUMMARY_TEMPLATE,
  fillTemplate,
} from './whatsapp.templates';
import type { NotifyInput, SaveConfigInput, TestMessageInput } from './whatsapp.schema';

const SETTING_KEY = 'whatsapp';

/** Keeps this secret's key separate from any other use of `SECRET_KEY`. */
const SEAL_LABEL = 'whatsapp-token';

interface StoredConfig {
  enabled: boolean;
  apiUrl: string;
  /** Sealed by `secretBox`. Null until a token has been entered. */
  tokenEnc: string | null;
  device: string;
  progressTemplate: string;
  achievedTemplate: string;
  summaryTemplate: string;
  summaryNumber: string;
}

const readStored = async (organizationId: string): Promise<StoredConfig> => {
  const row = await prisma.setting.findUnique({
    where: { organizationId_key: { organizationId, key: SETTING_KEY } },
  });
  const v = (row?.value ?? {}) as Partial<StoredConfig> & { token?: unknown };

  // The environment holds the defaults for a fresh install only; once it is saved from the
  // panel the database is the single answer.
  return {
    enabled: Boolean(v.enabled),
    apiUrl: v.apiUrl || env.WHATSAPP_API_URL,
    tokenEnc: typeof v.tokenEnc === 'string' ? v.tokenEnc : null,
    device: v.device ?? env.WHATSAPP_DEVICE ?? '',
    progressTemplate: v.progressTemplate || DEFAULT_PROGRESS_TEMPLATE,
    achievedTemplate: v.achievedTemplate || DEFAULT_ACHIEVED_TEMPLATE,
    summaryTemplate: v.summaryTemplate || DEFAULT_SUMMARY_TEMPLATE,
    summaryNumber: v.summaryNumber ?? '',
  };
};

const writeStored = (organizationId: string, value: StoredConfig) =>
  prisma.setting.upsert({
    where: { organizationId_key: { organizationId, key: SETTING_KEY } },
    create: {
      organizationId,
      key: SETTING_KEY,
      scope: 'whatsapp',
      value: value as unknown as Prisma.InputJsonValue,
    },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

// ---------------------------------------------------------------- what the panel sees

export interface PublicConfig {
  enabled: boolean;
  apiUrl: string;
  device: string;
  hasToken: boolean;
  /** Last four characters, so someone can tell which token is saved. Never the whole. */
  tokenHint: string | null;
  /** True when a token is stored but cannot be read - `SECRET_KEY` has changed. */
  tokenUnreadable: boolean;
  progressTemplate: string;
  achievedTemplate: string;
  summaryTemplate: string;
  summaryNumber: string;
}

export const getConfig = async (auth: AuthContext): Promise<PublicConfig> => {
  const stored = await readStored(auth.organizationId);
  const token = stored.tokenEnc ? unseal(SEAL_LABEL, stored.tokenEnc) : null;

  return {
    enabled: stored.enabled,
    apiUrl: stored.apiUrl,
    device: stored.device,
    hasToken: Boolean(stored.tokenEnc),
    tokenHint: token ? `••••${token.slice(-4)}` : null,
    tokenUnreadable: Boolean(stored.tokenEnc) && token === null,
    progressTemplate: stored.progressTemplate,
    achievedTemplate: stored.achievedTemplate,
    summaryTemplate: stored.summaryTemplate,
    summaryNumber: stored.summaryNumber,
  };
};

export const saveConfig = async (
  auth: AuthContext,
  input: SaveConfigInput,
  req: Request,
): Promise<PublicConfig> => {
  const before = await readStored(auth.organizationId);

  const next: StoredConfig = {
    enabled: input.enabled,
    apiUrl: input.apiUrl,
    // A blank token means "keep what is saved" - the browser never had the real one to
    // send back. Only a non-empty value replaces it.
    tokenEnc: input.token ? seal(SEAL_LABEL, input.token) : before.tokenEnc,
    device: input.device ?? before.device,
    progressTemplate: input.progressTemplate || before.progressTemplate,
    achievedTemplate: input.achievedTemplate || before.achievedTemplate,
    summaryTemplate: input.summaryTemplate || before.summaryTemplate,
    // Empty clears it, on purpose - switching the summary off has to be possible.
    summaryNumber: input.summaryNumber ?? before.summaryNumber,
  };

  if (next.enabled && !next.tokenEnc) {
    throw badRequest('Enter the gateway token before switching sending on', {
      token: 'A token is needed to send',
    });
  }
  if (next.enabled && !next.device) {
    throw badRequest('Enter the sending WhatsApp number before switching sending on', {
      device: 'The sending number is needed',
    });
  }

  await writeStored(auth.organizationId, next);

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Setting',
    entityLabel: 'WhatsApp',
    // Deliberately no token, not even the sealed form: the trail is read by people and
    // exported. Only whether one was replaced.
    oldValues: { enabled: before.enabled, device: before.device, apiUrl: before.apiUrl },
    newValues: {
      enabled: next.enabled,
      device: next.device,
      apiUrl: next.apiUrl,
      tokenReplaced: Boolean(input.token),
    },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return getConfig(auth);
};

/** The settings as the gateway needs them, or null when it is off or not set up. */
const liveConfig = async (organizationId: string): Promise<client.WhatsappConfig | null> => {
  const stored = await readStored(organizationId);
  if (!stored.enabled || !stored.tokenEnc) return null;
  const token = unseal(SEAL_LABEL, stored.tokenEnc);
  if (!token) return null;
  return { apiUrl: stored.apiUrl, token, device: stored.device };
};

/** Usable even while sending is switched off, so the panel can test before going live. */
const configForTesting = async (organizationId: string): Promise<client.WhatsappConfig> => {
  const stored = await readStored(organizationId);
  if (!stored.tokenEnc) throw badRequest('Enter the gateway token first');
  const token = unseal(SEAL_LABEL, stored.tokenEnc);
  if (!token) {
    throw badRequest(
      'The saved token cannot be read - SECRET_KEY has changed since it was entered. Enter the token again.',
    );
  }
  return { apiUrl: stored.apiUrl, token, device: stored.device };
};

export const getStatus = async (auth: AuthContext) => {
  const stored = await readStored(auth.organizationId);
  if (!stored.tokenEnc) {
    return { configured: false, enabled: stored.enabled, device: null, balance: null };
  }

  const cfg = await configForTesting(auth.organizationId);
  const [status, balance] = await Promise.all([
    client.getDeviceStatus(cfg),
    client.getBalance(cfg),
  ]);

  return {
    configured: true,
    enabled: stored.enabled,
    device: status,
    balance,
  };
};

export const sendTest = async (auth: AuthContext, input: TestMessageInput, req: Request) => {
  const cfg = await configForTesting(auth.organizationId);
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: auth.organizationId },
    select: { name: true },
  });

  const message =
    input.message ||
    `Test message from ${org.name}. If you are reading this, the WhatsApp settings are working.`;

  const reply = await client.sendMessage(cfg, input.to, message);

  await prisma.whatsappMessage.create({
    data: {
      organizationId: auth.organizationId,
      eventType: 'TEST',
      toNumber: input.to,
      message,
      status: reply.ok ? 'SENT' : 'FAILED',
      attempts: 1,
      sentAt: reply.ok ? new Date() : null,
      error: reply.ok ? null : (reply.error ?? 'The gateway refused it'),
      providerMessageId: typeof reply.id === 'string' ? reply.id : null,
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'EXPORT',
    entityType: 'WhatsappMessage',
    entityLabel: `Test to ${input.to}`,
    newValues: { ok: reply.ok },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { ok: reply.ok, error: reply.ok ? null : (reply.error ?? 'The gateway refused it') };
};

// ---------------------------------------------------------------- the outbox

export const listMessages = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, {
    sortable: ['createdAt', 'status'] as const,
    defaultSort: 'createdAt',
    defaultDir: 'desc',
  });

  const statusFilter =
    typeof req.query.status === 'string' && req.query.status !== 'ALL'
      ? (req.query.status as 'PENDING' | 'SENT' | 'FAILED' | 'CANCELLED')
      : null;

  const where = {
    organizationId: auth.organizationId,
    ...(statusFilter ? { status: statusFilter } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.whatsappMessage.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
    }),
    prisma.whatsappMessage.count({ where }),
  ]);

  return paginate(
    rows.map((r) => ({
      id: r.id,
      eventType: r.eventType,
      toNumber: r.toNumber,
      message: r.message,
      status: r.status,
      attempts: r.attempts,
      error: r.error,
      sentAt: r.sentAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
    total,
    q,
  );
};

/**
 * Puts a failed message back in the queue. `attempts` is reset so the worker's backoff
 * starts again rather than treating a deliberate retry as the fourth failure.
 */
export const resend = async (auth: AuthContext, id: string, req: Request) => {
  const row = await prisma.whatsappMessage.findFirst({
    where: { id, organizationId: auth.organizationId },
  });
  if (!row) throw notFound('That message is not here');
  if (row.status === 'SENT') throw badRequest('That message has already gone out');

  await prisma.whatsappMessage.update({
    where: { id },
    data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), error: null },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'WhatsappMessage',
    entityId: id,
    entityLabel: `Requeued for ${row.toNumber}`,
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { queued: true };
};

export const cancel = async (auth: AuthContext, id: string, req: Request) => {
  const row = await prisma.whatsappMessage.findFirst({
    where: { id, organizationId: auth.organizationId },
  });
  if (!row) throw notFound('That message is not here');
  if (row.status === 'SENT') throw badRequest('That message has already gone out');

  await prisma.whatsappMessage.update({ where: { id }, data: { status: 'CANCELLED' } });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'STATUS_CHANGE',
    entityType: 'WhatsappMessage',
    entityId: id,
    entityLabel: `Cancelled for ${row.toNumber}`,
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { cancelled: true };
};

// ---------------------------------------------------------------- the real triggers

/**
 * Queues a progress or congratulations message for one doctor.
 *
 * The `dedupeKey` is what stops the same message going twice: it carries the kind, the
 * join, and - for a progress update - the day. So a nightly job, or somebody pressing the
 * button twice, queues one message.
 */
export const queueDoctorMessage = async (
  auth: AuthContext,
  input: NotifyInput,
  req: Request,
) => {
  const cfg = await liveConfig(auth.organizationId);
  if (!cfg) {
    throw badRequest('Switch WhatsApp on in Settings first, and enter the token and number');
  }

  const join = await prisma.doctorScheme.findFirst({
    where: { id: input.doctorSchemeId, organizationId: auth.organizationId },
    include: {
      doctor: { select: { name: true, clinic: true, mobile: true } },
      scheme: { select: { name: true, targetAmount: true, details: true } },
    },
  });
  if (!join) throw notFound('That scheme choice is not here');
  if (!join.doctor.mobile) throw badRequest(`${join.doctor.name} has no mobile number saved`);

  const stored = await readStored(auth.organizationId);
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: auth.organizationId },
    select: { name: true, phone: true },
  });

  const totals = await salesTotalsFor(auth.organizationId, [join.id]);
  const achieved = (totals.get(join.id) ?? 0) + Number(join.openingAmount);
  const target = Number(join.scheme.targetAmount);
  const percent = target > 0 ? Math.round((achieved / target) * 100) : 0;

  if (input.kind === 'ACHIEVED' && achieved < target) {
    throw badRequest(
      `${join.doctor.name} is at ${percent}% - send a progress update instead of a congratulations.`,
    );
  }

  const message = fillTemplate(
    input.kind === 'ACHIEVED' ? stored.achievedTemplate : stored.progressTemplate,
    {
      doctor_name: join.doctor.name,
      clinic: join.doctor.clinic,
      scheme_name: join.scheme.name,
      target: formatINR(target),
      achieved: formatINR(achieved),
      remaining: formatINR(Math.max(0, target - achieved)),
      percent,
      reward: join.scheme.details,
      company_name: org.name,
      company_phone: org.phone ?? '',
    },
  );

  const today = new Date().toISOString().slice(0, 10);
  const dedupeKey =
    input.kind === 'ACHIEVED'
      ? `ACHIEVED:${join.id}`
      : `PROGRESS:${join.id}:${today}`;

  const existing = await prisma.whatsappMessage.findFirst({
    where: { organizationId: auth.organizationId, dedupeKey },
  });
  if (existing) {
    return {
      queued: false,
      alreadyQueued: true,
      status: existing.status,
      message: existing.message,
    };
  }

  const row = await prisma.whatsappMessage.create({
    data: {
      organizationId: auth.organizationId,
      eventType: input.kind,
      refType: 'DoctorScheme',
      refId: join.id,
      toNumber: join.doctor.mobile,
      message,
      dedupeKey,
      status: 'PENDING',
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'WhatsappMessage',
    entityId: row.id,
    entityLabel: `${input.kind} to ${join.doctor.name}`,
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { queued: true, alreadyQueued: false, status: row.status, message: row.message };
};

/** Previews what a template produces for a real doctor, without queueing anything. */
export const preview = async (auth: AuthContext, doctorSchemeId: string, kind: NotifyInput['kind']) => {
  const join = await prisma.doctorScheme.findFirst({
    where: { id: doctorSchemeId, organizationId: auth.organizationId },
    include: {
      doctor: { select: { name: true, clinic: true, mobile: true } },
      scheme: { select: { name: true, targetAmount: true, details: true } },
    },
  });
  if (!join) throw notFound('That scheme choice is not here');

  const stored = await readStored(auth.organizationId);
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: auth.organizationId },
    select: { name: true, phone: true },
  });

  const totals = await salesTotalsFor(auth.organizationId, [join.id]);
  const achieved = (totals.get(join.id) ?? 0) + Number(join.openingAmount);
  const target = Number(join.scheme.targetAmount);
  const percent = target > 0 ? Math.round((achieved / target) * 100) : 0;

  return {
    to: join.doctor.mobile,
    doctorName: join.doctor.name,
    isAchieved: achieved >= target,
    message: fillTemplate(
      kind === 'ACHIEVED' ? stored.achievedTemplate : stored.progressTemplate,
      {
        doctor_name: join.doctor.name,
        clinic: join.doctor.clinic,
        scheme_name: join.scheme.name,
        target: formatINR(target),
        achieved: formatINR(achieved),
        remaining: formatINR(Math.max(0, target - achieved)),
        percent,
        reward: join.scheme.details,
        company_name: org.name,
        company_phone: org.phone ?? '',
      },
    ),
  };
};

/** Used by the worker. Exported here so the sealing stays in one file. */
export const liveConfigFor = liveConfig;
