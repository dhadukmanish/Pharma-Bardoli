/**
 * The team: who can sign in, and as what.
 *
 * Four things this module refuses to do, and each is here because the alternative is an
 * agency locked out of its own panel or a salesperson who can quietly widen their own
 * access:
 *
 *   1. You cannot deactivate or remove yourself.
 *   2. You cannot remove the last super admin, or take the last one's super status away.
 *   3. You cannot grant super-admin status at all - it is set once, by the seed.
 *   4. You cannot change an existing account's email. That is the login; moving it is a
 *      way to take over somebody's account. Deactivate and create a new one.
 *
 * Deactivating bumps `tokenVersion`, so the person is signed out of every device on their
 * next request rather than up to fifteen minutes later.
 */

import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import { ALL_PERMISSIONS } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { env } from '../../lib/env';
import { badRequest, conflict, forbidden, notFound } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import { parseListQuery, paginate, searchAcross } from '../../lib/list';
import type { AuthContext } from '../../middleware/auth';
import type { CreateUserInput, ResetPasswordInput, UpdateUserInput } from './team.schema';

const SORTABLE = ['fullName', 'email', 'createdAt', 'lastLoginAt'] as const;

const USER_INCLUDE = {
  roles: { include: { role: { select: { id: true, name: true, slug: true, isSystem: true } } } },
  salesperson: { select: { id: true, name: true, zone: true } },
} as const;

type UserRow = {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  designation: string | null;
  employeeCode: string | null;
  avatarUrl: string | null;
  status: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  failedLoginAttempts: number;
  createdAt: Date;
  roles: Array<{ role: { id: string; name: string; slug: string; isSystem: boolean } }>;
  salesperson: { id: string; name: string; zone: string } | null;
};

const toDto = (r: UserRow, viewerId: string) => ({
  id: r.id,
  fullName: r.fullName,
  email: r.email,
  mobile: r.mobile,
  designation: r.designation,
  employeeCode: r.employeeCode,
  avatarUrl: r.avatarUrl,
  status: r.status,
  isSuperAdmin: r.isSuperAdmin,
  mustChangePassword: r.mustChangePassword,
  isActive: r.isActive,
  /** So the panel can grey out the actions that would fail, rather than offering them. */
  isSelf: r.id === viewerId,
  /** Locked out right now by failed sign-ins - different from being deactivated. */
  isLockedOut: Boolean(r.lockedUntil && r.lockedUntil > new Date()),
  failedLoginAttempts: r.failedLoginAttempts,
  lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
  roles: r.roles.map((ur) => ({
    id: ur.role.id,
    name: ur.role.name,
    slug: ur.role.slug,
    isSystem: ur.role.isSystem,
  })),
  salesperson: r.salesperson,
});

export type TeamUserDto = ReturnType<typeof toDto>;

export const list = async (auth: AuthContext, req: Request) => {
  const q = parseListQuery(req, { sortable: SORTABLE, defaultSort: 'fullName', allowAll: true });

  const includeInactive = req.query.includeInactive === 'true';

  const where = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...(includeInactive ? {} : { isActive: true }),
    ...(q.search
      ? { OR: searchAcross(q.search, ['fullName', 'email', 'designation', 'employeeCode'] as const) }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { [q.sortBy]: q.sortDir },
      skip: q.skip,
      take: q.take,
      include: USER_INCLUDE,
    }),
    prisma.user.count({ where }),
  ]);

  return paginate(
    rows.map((r) => toDto(r as unknown as UserRow, auth.userId)),
    total,
    q,
  );
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.user.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
    include: USER_INCLUDE,
  });
  if (!row) throw notFound('That account is not here');
  return row as unknown as UserRow;
};

export const get = async (auth: AuthContext, id: string) =>
  toDto(await findOwn(auth, id), auth.userId);

/** Roles the caller may hand out, with how many people already hold each. */
export const assignableRoles = async (auth: AuthContext) => {
  const rows = await prisma.role.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null, isActive: true },
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { users: true, permissions: true } } },
  });

  return rows
    /**
     * Only a super admin may hand out super_admin, and in practice nobody does - it is set
     * once by the seed. Hiding it from everyone else keeps it from looking like an option.
     */
    .filter((r) => r.slug !== 'super_admin' || auth.isSuperAdmin)
    .map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      description: r.description,
      isSystem: r.isSystem,
      userCount: r._count.users,
      permissionCount: r._count.permissions,
    }));
};

const assertRolesExist = async (auth: AuthContext, roleIds: string[]) => {
  const roles = await prisma.role.findMany({
    where: { id: { in: roleIds }, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true, slug: true },
  });
  if (roles.length !== roleIds.length) {
    throw badRequest('One of those roles is not here', { roleIds: 'Choose a role' });
  }
  if (!auth.isSuperAdmin && roles.some((r) => r.slug === 'super_admin')) {
    throw forbidden('Only a super admin can grant super-admin access');
  }
  return roles;
};

const assertSalespersonFree = async (
  auth: AuthContext,
  salespersonId: string | null,
  exceptUserId?: string,
) => {
  if (!salespersonId) return;
  const sp = await prisma.salesperson.findFirst({
    where: { id: salespersonId, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true, name: true, userId: true },
  });
  if (!sp) throw badRequest('That salesperson is not here', { salespersonId: 'Choose a salesperson' });
  if (sp.userId && sp.userId !== exceptUserId) {
    throw conflict(`${sp.name} is already linked to another account`);
  }
};

export const create = async (auth: AuthContext, input: CreateUserInput, req: Request) => {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw conflict(
      existing.deletedAt || !existing.isActive
        ? `${input.email} belonged to an account that has been deactivated. Reactivate it instead of creating a new one.`
        : `${input.email} already has an account`,
    );
  }

  await assertRolesExist(auth, input.roleIds);
  await assertSalespersonFree(auth, input.salespersonId);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        organizationId: auth.organizationId,
        fullName: input.fullName,
        email: input.email,
        mobile: input.mobile,
        designation: input.designation,
        employeeCode: input.employeeCode,
        passwordHash: await bcrypt.hash(input.password, env.BCRYPT_ROUNDS),
        status: 'ACTIVE',
        // Whoever created the account knows this password, so it is a way in rather than
        // a password. The panel makes them replace it before anything else.
        mustChangePassword: true,
        isSuperAdmin: false,
        createdById: auth.userId,
        updatedById: auth.userId,
        roles: { create: input.roleIds.map((roleId) => ({ roleId, createdById: auth.userId })) },
      },
      include: USER_INCLUDE,
    });

    if (input.salespersonId) {
      await tx.salesperson.update({
        where: { id: input.salespersonId },
        data: { userId: created.id },
      });
    }

    return created;
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'User',
    entityId: user.id,
    entityLabel: `${user.fullName} <${user.email}>`,
    // Never the password, not even its length.
    newValues: {
      email: user.email,
      roles: user.roles.map((r) => r.role.slug),
      linkedSalesperson: input.salespersonId ?? null,
    },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto((await findOwn(auth, user.id)) as UserRow, auth.userId);
};

export const update = async (
  auth: AuthContext,
  id: string,
  input: UpdateUserInput,
  req: Request,
) => {
  const before = await findOwn(auth, id);
  await assertRolesExist(auth, input.roleIds);
  await assertSalespersonFree(auth, input.salespersonId, id);

  const beforeRoles = before.roles.map((r) => r.role.slug).sort();

  /**
   * A super admin bypasses every permission check, so their roles are decoration - but
   * taking the last one's roles away would still be a confusing thing to allow silently.
   */
  if (before.isSuperAdmin && !auth.isSuperAdmin) {
    throw forbidden('Only a super admin can change a super admin');
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: {
        fullName: input.fullName,
        mobile: input.mobile,
        designation: input.designation,
        employeeCode: input.employeeCode,
        updatedById: auth.userId,
      },
    });

    // Replaced wholesale rather than diffed: the form sends the complete set, and a
    // role assignment has no identity worth preserving.
    await tx.userRole.deleteMany({ where: { userId: id } });
    await tx.userRole.createMany({
      data: input.roleIds.map((roleId) => ({ userId: id, roleId, createdById: auth.userId })),
    });

    // Unlink whatever salesperson pointed here, then link the chosen one.
    await tx.salesperson.updateMany({ where: { userId: id }, data: { userId: null } });
    if (input.salespersonId) {
      await tx.salesperson.update({ where: { id: input.salespersonId }, data: { userId: id } });
    }
  });

  const after = await findOwn(auth, id);
  const afterRoles = after.roles.map((r) => r.role.slug).sort();
  const rolesChanged = JSON.stringify(beforeRoles) !== JSON.stringify(afterRoles);

  const oldValues = {
    fullName: before.fullName,
    mobile: before.mobile,
    designation: before.designation,
    employeeCode: before.employeeCode,
    roles: beforeRoles,
    salespersonId: before.salesperson?.id ?? null,
  };
  const newValues = {
    fullName: after.fullName,
    mobile: after.mobile,
    designation: after.designation,
    employeeCode: after.employeeCode,
    roles: afterRoles,
    salespersonId: after.salesperson?.id ?? null,
  };

  await recordAudit({
    organizationId: auth.organizationId,
    action: rolesChanged ? 'PERMISSION_CHANGE' : 'UPDATE',
    entityType: 'User',
    entityId: id,
    entityLabel: `${after.fullName} <${after.email}>`,
    oldValues,
    newValues,
    changedFields: diffFields(oldValues, newValues),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(after, auth.userId);
};

/** How many super admins are left, for the guards below. */
const superAdminCount = (organizationId: string) =>
  prisma.user.count({
    where: { organizationId, isSuperAdmin: true, isActive: true, deletedAt: null },
  });

export const setActive = async (
  auth: AuthContext,
  id: string,
  isActive: boolean,
  req: Request,
) => {
  const user = await findOwn(auth, id);

  if (!isActive) {
    // Locking yourself out of the panel you administer is not a thing to allow by accident.
    if (id === auth.userId) throw badRequest('You cannot deactivate your own account');
    if (user.isSuperAdmin && (await superAdminCount(auth.organizationId)) <= 1) {
      throw badRequest(
        'That is the only super admin. Make somebody else one first, or the agency would be locked out of its own settings.',
      );
    }
  }

  await prisma.user.update({
    where: { id },
    data: {
      isActive,
      status: isActive ? 'ACTIVE' : 'SUSPENDED',
      // Signs them out of every device on their next request. Without this they would
      // keep working with a live access token for up to fifteen minutes.
      ...(isActive ? {} : { tokenVersion: { increment: 1 } }),
      // Coming back should not inherit an old lockout.
      ...(isActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
      updatedById: auth.userId,
    },
  });

  if (!isActive) {
    await prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'account deactivated' },
    });
  }

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'STATUS_CHANGE',
    entityType: 'User',
    entityId: id,
    entityLabel: `${user.fullName} <${user.email}>`,
    oldValues: { isActive: user.isActive },
    newValues: { isActive },
    changedFields: ['isActive'],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return toDto(await findOwn(auth, id), auth.userId);
};

/**
 * An administrator setting a one-time password, because somebody is locked out or has
 * forgotten theirs. There is no email on this system to send a reset link through, so the
 * administrator tells them and the account forces a change on first use.
 */
export const resetPassword = async (
  auth: AuthContext,
  id: string,
  input: ResetPasswordInput,
  req: Request,
) => {
  const user = await findOwn(auth, id);
  if (user.isSuperAdmin && !auth.isSuperAdmin) {
    throw forbidden('Only a super admin can reset a super admin password');
  }

  await prisma.user.update({
    where: { id },
    data: {
      passwordHash: await bcrypt.hash(input.password, env.BCRYPT_ROUNDS),
      mustChangePassword: true,
      // Every token they hold dies. If somebody else was in their account, they are out.
      tokenVersion: { increment: 1 },
      failedLoginAttempts: 0,
      lockedUntil: null,
      updatedById: auth.userId,
    },
  });

  await prisma.refreshToken.updateMany({
    where: { userId: id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'password reset by an administrator' },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: id,
    entityLabel: `${user.fullName} <${user.email}>`,
    // Deliberately nothing about the password itself.
    newValues: { by: auth.email, forcedChange: true },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { reset: true };
};

/** Clears a failed-sign-in lockout without touching the password. */
export const unlock = async (auth: AuthContext, id: string, req: Request) => {
  const user = await findOwn(auth, id);

  await prisma.user.update({
    where: { id },
    data: { failedLoginAttempts: 0, lockedUntil: null, updatedById: auth.userId },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'STATUS_CHANGE',
    entityType: 'User',
    entityId: id,
    entityLabel: `${user.fullName} <${user.email}>`,
    newValues: { unlocked: true },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { unlocked: true };
};

/** Every permission in the catalog, grouped by module, for the matrix screen. */
export const permissionCatalog = async () => {
  const rows = await prisma.permission.findMany({
    orderBy: [{ module: 'asc' }, { action: 'asc' }],
    select: { id: true, key: true, module: true, action: true },
  });

  const byModule = new Map<string, Array<{ id: string; key: string; action: string }>>();
  for (const p of rows) {
    const list = byModule.get(p.module) ?? [];
    list.push({ id: p.id, key: p.key, action: p.action });
    byModule.set(p.module, list);
  }

  return {
    modules: [...byModule.entries()].map(([module, permissions]) => ({ module, permissions })),
    total: rows.length,
    // The catalog is the source of truth; if these disagree the seed has not been run.
    catalogSize: ALL_PERMISSIONS.length,
  };
};
