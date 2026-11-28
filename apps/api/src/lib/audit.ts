/**
 * The audit trail. Append-only, and deliberately forgiving: a failure to write an audit
 * row must never fail the action it was recording. Losing one line of the trail is bad;
 * refusing a sale because the trail is full is worse.
 *
 * Never put a credential in here, not even an encrypted one - this table is read by
 * people, and exported.
 */

import type { AuditAction, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from './prisma';

export interface AuditEntry {
  organizationId?: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  /** Something a human recognises in a list: an invoice number, a doctor's name. */
  entityLabel?: string | null;
  oldValues?: Prisma.InputJsonValue | null;
  newValues?: Prisma.InputJsonValue | null;
  changedFields?: string[];
  actorId?: string | null;
  actorEmail?: string | null;
  req?: Request;
}

/** `req.ip` is only the visitor's own address when TRUST_PROXY matches the real chain. */
export const clientIp = (req?: Request): string | undefined =>
  req ? (req.ip ?? req.socket.remoteAddress ?? undefined) : undefined;

export const userAgentOf = (req?: Request): string | undefined => {
  const ua = req?.get('user-agent');
  return ua ? ua.slice(0, 500) : undefined;
};

export const recordAudit = async (entry: AuditEntry): Promise<void> => {
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: entry.organizationId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        entityLabel: entry.entityLabel ?? null,
        oldValues: entry.oldValues ?? undefined,
        newValues: entry.newValues ?? undefined,
        changedFields: entry.changedFields ?? [],
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        ipAddress: clientIp(entry.req),
        userAgent: userAgentOf(entry.req),
      },
    });
  } catch (err) {
    console.error('[audit] could not write an audit row', err);
  }
};

/**
 * Which fields actually changed, for an UPDATE row. Compared loosely on their JSON form so
 * a Date and its string, or a Decimal and its number, do not read as a change when the
 * value is the same.
 */
export const diffFields = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] =>
  Object.keys(after).filter((key) => {
    const a = before[key];
    const b = after[key];
    if (a === b) return false;
    return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  });
