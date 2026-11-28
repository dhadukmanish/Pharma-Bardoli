/**
 * Roles and what they may do.
 *
 * The `Permission` table is generated from the catalog in `packages/types` and must never
 * be edited by hand - the next seed would prune anything that is not in the catalog. What
 * IS editable is which permissions a role holds, which is what this module does.
 *
 * `super_admin` is not editable at all. It bypasses every check via `User.isSuperAdmin`,
 * so giving it rows would be a second, drifting answer to the same question.
 */

import type { Request } from 'express';
import { ALL_PERMISSIONS, type PermissionKey } from '@bpa/types';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../../lib/http';
import { recordAudit } from '../../lib/audit';
import type { AuthContext } from '../../middleware/auth';
import type { RoleInput, RolePermissionsInput } from './team.schema';

const slugify = (name: string) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

export const list = async (auth: AuthContext) => {
  const rows = await prisma.role.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null },
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: {
      _count: { select: { users: true } },
      permissions: { select: { permission: { select: { key: true } } } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    isSystem: r.isSystem,
    isActive: r.isActive,
    userCount: r._count.users,
    permissionKeys: r.permissions.map((rp) => rp.permission.key),
    /**
     * A super admin bypasses the check, so its empty permission list is correct rather
     * than a gap. The panel says so instead of showing "0 permissions" and alarming
     * somebody.
     */
    bypassesChecks: r.slug === 'super_admin',
  }));
};

const findOwn = async (auth: AuthContext, id: string) => {
  const row = await prisma.role.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
    include: { permissions: { select: { permission: { select: { key: true } } } } },
  });
  if (!row) throw notFound('That role is not here');
  return row;
};

export const create = async (auth: AuthContext, input: RoleInput, req: Request) => {
  const slug = slugify(input.name);
  if (!slug) throw badRequest('That name cannot be used', { name: 'Use letters or digits' });

  const clash = await prisma.role.findFirst({
    where: { organizationId: auth.organizationId, slug, deletedAt: null },
    select: { id: true },
  });
  if (clash) throw conflict(`There is already a role called ${input.name}`);

  const role = await prisma.role.create({
    data: {
      organizationId: auth.organizationId,
      name: input.name,
      slug,
      description: input.description,
      // Only the seed creates system roles. Anything made here is the agency's own and
      // can be renamed or removed later.
      isSystem: false,
    },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'CREATE',
    entityType: 'Role',
    entityId: role.id,
    entityLabel: role.name,
    newValues: { name: role.name, slug: role.slug },
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { id: role.id, name: role.name, slug: role.slug, description: role.description };
};

export const update = async (auth: AuthContext, id: string, input: RoleInput, req: Request) => {
  const before = await findOwn(auth, id);
  if (before.isSystem) {
    throw forbidden(
      `${before.name} is a built-in role and cannot be renamed. You can still change what it may do.`,
    );
  }

  const after = await prisma.role.update({
    where: { id },
    data: { name: input.name, description: input.description },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Role',
    entityId: id,
    entityLabel: after.name,
    oldValues: { name: before.name, description: before.description },
    newValues: { name: after.name, description: after.description },
    changedFields: ['name', 'description'],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { id: after.id, name: after.name, slug: after.slug, description: after.description };
};

/**
 * Replaces a role's permissions with exactly the set given.
 *
 * Whole-set rather than a diff, because the matrix screen knows the whole set and a diff
 * would race with somebody else's change. Unknown keys are refused rather than ignored: a
 * key that is not in the catalog means the caller and the server disagree about what
 * exists, and silently dropping it would grant less than the admin thinks they granted.
 */
export const setPermissions = async (
  auth: AuthContext,
  id: string,
  input: RolePermissionsInput,
  req: Request,
) => {
  const role = await findOwn(auth, id);

  if (role.slug === 'super_admin') {
    throw forbidden(
      'A super admin bypasses every permission check, so there is nothing to set here.',
    );
  }

  const wanted = [...new Set(input.permissionKeys)];
  const unknown = wanted.filter((k) => !(ALL_PERMISSIONS as string[]).includes(k));
  if (unknown.length > 0) {
    throw badRequest(
      `${unknown.length} of those permissions do not exist: ${unknown.slice(0, 3).join(', ')}`,
    );
  }

  /**
   * An admin removing their own access to Users & Roles would be unable to put it back.
   * Refused for the role the caller actually holds - a super admin is unaffected, because
   * they bypass the check anyway.
   */
  if (!auth.isSuperAdmin && auth.roles.includes(role.slug)) {
    const stillAdmin =
      wanted.includes('users:update' satisfies PermissionKey) &&
      wanted.includes('roles:update' satisfies PermissionKey);
    if (!stillAdmin) {
      throw badRequest(
        'That would remove your own access to Users & Roles, and you would not be able to put it back. Ask a super admin, or change a role you do not hold.',
      );
    }
  }

  const permissions = await prisma.permission.findMany({
    where: { key: { in: wanted } },
    select: { id: true, key: true },
  });

  const before = role.permissions.map((rp) => rp.permission.key).sort();

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: id } });
    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({
          roleId: id,
          permissionId: p.id,
          createdById: auth.userId,
        })),
      });
    }
  });

  const after = wanted.sort();
  const added = after.filter((k) => !before.includes(k));
  const removed = before.filter((k) => !after.includes(k));

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'PERMISSION_CHANGE',
    entityType: 'Role',
    entityId: id,
    entityLabel: role.name,
    oldValues: { permissions: before },
    newValues: { permissions: after },
    // The useful part of the trail: what actually moved, not two long lists to compare.
    changedFields: [...added.map((k) => `+${k}`), ...removed.map((k) => `-${k}`)],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  /**
   * Nobody needs signing out. Permissions are read from the database on every request
   * (see middleware/auth.ts), so this applies to everyone holding the role on their very
   * next click.
   */
  return { permissionKeys: after, added: added.length, removed: removed.length, userCount: 0 };
};

export const remove = async (auth: AuthContext, id: string, req: Request) => {
  const role = await prisma.role.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
    include: { _count: { select: { users: true } } },
  });
  if (!role) throw notFound('That role is not here');

  if (role.isSystem) {
    throw forbidden(`${role.name} is a built-in role and cannot be removed.`);
  }
  if (role._count.users > 0) {
    throw conflict(
      `${role._count.users} ${role._count.users === 1 ? 'person holds' : 'people hold'} ${role.name}. Move them to another role first.`,
    );
  }

  await prisma.role.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false },
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'DELETE',
    entityType: 'Role',
    entityId: id,
    entityLabel: role.name,
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { removed: true };
};
