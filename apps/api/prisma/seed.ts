/**
 * Foundation seed. Idempotent - run it as often as you like.
 *
 *   npm run db:seed --workspace=apps/api
 *
 * It creates the agency, reconciles the `Permission` table against the catalog in
 * packages/types, creates the four system roles, the first admin, and the default
 * settings rows. It creates NO business data; `seed-demo.ts` does that separately, so
 * production can be seeded without the mockup's sample doctors turning up in it.
 */

import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import {
  ALL_PERMISSIONS,
  ROLE_PRESETS,
  SYSTEM_ROLES,
  type SystemRoleSlug,
} from '@bpa/types';
import { env } from '../src/lib/env';

const prisma = new PrismaClient();

const ORG_CODE = 'BPA';

const ROLE_NAMES: Record<SystemRoleSlug, { name: string; description: string }> = {
  super_admin: {
    name: 'Super Admin',
    description: 'The owner. Bypasses every permission check and cannot be locked out.',
  },
  admin: {
    name: 'Admin',
    description: 'Full access to every module, including settings and the WhatsApp token.',
  },
  manager: {
    name: 'Manager',
    description: 'Runs the masters and the schemes. Cannot change settings or send WhatsApp.',
  },
  salesperson: {
    name: 'Salesperson (MR)',
    description: 'Sees their own doctors, adds doctors and enters sales. Read-only on masters.',
  },
};

const step = (msg: string) => console.log(`\n== ${msg}`);
const done = (msg: string) => console.log(`   ${msg}`);

/**
 * The catalog is the source of truth, so this both adds and removes. A key that has been
 * dropped from MODULE_PERMISSIONS must not linger: it would keep granting access through
 * whatever roles still referenced it.
 */
const syncPermissions = async () => {
  step('permissions');

  for (const key of ALL_PERMISSIONS) {
    const [module, action] = key.split(':') as [string, string];
    await prisma.permission.upsert({
      where: { key },
      update: { module, action },
      create: { key, module, action },
    });
  }

  const stale = await prisma.permission.findMany({
    where: { key: { notIn: [...ALL_PERMISSIONS] } },
    select: { id: true, key: true },
  });

  if (stale.length) {
    // RolePermission cascades, so the grants go with them.
    await prisma.permission.deleteMany({ where: { id: { in: stale.map((p) => p.id) } } });
    done(`removed ${stale.length} stale: ${stale.map((p) => p.key).join(', ')}`);
  }

  done(`${ALL_PERMISSIONS.length} permissions in the catalog`);
};

const upsertOrganization = async () => {
  step('organization');

  const org = await prisma.organization.upsert({
    where: { code: ORG_CODE },
    update: {},
    create: {
      code: ORG_CODE,
      name: 'Bardoli Pharma Agency',
      legalName: 'Bardoli Pharma Agency',
      city: 'Bardoli',
      state: 'Gujarat',
      country: 'India',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      fiscalYearStartMonth: 4,
    },
  });

  // `update: {}` on purpose - the client edits all of this in Settings, and a re-seed
  // must not overwrite what they typed.
  done(`${org.name} (${org.code})`);
  return org;
};

/**
 * Presets are applied when a role is created and never again, because an admin may have
 * deliberately changed what a Manager can do and a re-seed is not the place to undo that.
 *
 * The one exception is `admin`, which is topped up with anything new in the catalog. A new
 * module that the owner cannot see is a bug, not a policy.
 */
const syncRoles = async (organizationId: string) => {
  step('roles');

  const permissions = await prisma.permission.findMany({ select: { id: true, key: true } });
  const idByKey = new Map(permissions.map((p) => [p.key, p.id]));

  for (const slug of SYSTEM_ROLES) {
    const meta = ROLE_NAMES[slug];
    const existing = await prisma.role.findUnique({
      where: { organizationId_slug: { organizationId, slug } },
      include: { permissions: { select: { permissionId: true } } },
    });

    if (!existing) {
      const wanted = slug === 'super_admin' ? [] : ROLE_PRESETS[slug];
      await prisma.role.create({
        data: {
          organizationId,
          slug,
          name: meta.name,
          description: meta.description,
          isSystem: true,
          permissions: {
            create: wanted
              .map((key) => idByKey.get(key))
              .filter((id): id is string => Boolean(id))
              .map((permissionId) => ({ permissionId })),
          },
        },
      });
      done(`created ${meta.name} with ${wanted.length} permissions`);
      continue;
    }

    if (slug === 'admin') {
      const held = new Set(existing.permissions.map((p) => p.permissionId));
      const missing = ROLE_PRESETS.admin
        .map((key) => idByKey.get(key))
        .filter((id): id is string => Boolean(id) && !held.has(id as string));

      if (missing.length) {
        await prisma.rolePermission.createMany({
          data: missing.map((permissionId) => ({ roleId: existing.id, permissionId })),
          skipDuplicates: true,
        });
        done(`${meta.name}: added ${missing.length} new permission(s) from the catalog`);
      } else {
        done(`${meta.name}: up to date`);
      }
      continue;
    }

    done(`${meta.name}: exists, left as configured`);
  }
};

const upsertAdmin = async (organizationId: string) => {
  step('first admin');

  const email = (process.env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  const fullName = (process.env.SEED_ADMIN_NAME ?? 'Agency Admin').trim();

  /**
   * Is there anybody who can administer this installation already? Checked FIRST, and
   * before the password is looked at, because `release.sh` runs this seed on every
   * release and the deploy README tells the client to blank SEED_ADMIN_PASSWORD once they
   * have signed in and changed it. Demanding a password here would make every future
   * release fail at this step, which is exactly the sort of thing that only shows up on
   * the first update after go-live.
   */
  const existingSuper = await prisma.user.findFirst({
    where: { organizationId, isSuperAdmin: true, isActive: true, deletedAt: null },
    select: { id: true, email: true },
  });
  if (existingSuper) {
    done(`${existingSuper.email} already administers this installation - nothing to do`);
    done('SEED_ADMIN_PASSWORD is not needed and is ignored from here on');
    return existingSuper;
  }

  if (email) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      // Never rewrite a live account's password from a file on disk. Someone has signed
      // in and changed it since, and a re-seed is not a password reset.
      done(`${email} already exists - password untouched`);
      return existing;
    }
  }

  // Only now, when an account genuinely has to be created, does a password matter.
  if (!email || !password) {
    throw new Error(
      'There is no administrator yet, so SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in apps/api/.env for this first seed.',
    );
  }
  if (password === 'replace-me-before-seeding' || password.length < 10) {
    throw new Error(
      'SEED_ADMIN_PASSWORD is a placeholder or too short. Put a real password of at least 10 characters in apps/api/.env.',
    );
  }

  const superAdminRole = await prisma.role.findUnique({
    where: { organizationId_slug: { organizationId, slug: 'super_admin' } },
  });
  if (!superAdminRole) throw new Error('The super_admin role is missing - roles did not seed.');

  const user = await prisma.user.create({
    data: {
      organizationId,
      email,
      fullName,
      passwordHash: await bcrypt.hash(password, env.BCRYPT_ROUNDS),
      designation: 'Proprietor',
      status: 'ACTIVE',
      isSuperAdmin: true,
      // The password came from a file that other people can read. It is a way in, not a
      // password, and the panel makes them change it before anything else.
      mustChangePassword: true,
      roles: { create: [{ roleId: superAdminRole.id }] },
    },
  });

  done(`created ${user.email} - the password is the one in apps/api/.env`);
  done('it must be changed on first sign-in');
  return user;
};

/**
 * Default settings rows, so the Settings screen has something to render before anyone has
 * saved anything. `update: {}` keeps whatever the client has since configured.
 *
 * The WhatsApp row deliberately has no token: it is entered in the panel and encrypted
 * with SECRET_KEY on the way in, never seeded from a file.
 */
const seedSettings = async (organizationId: string) => {
  step('settings');

  const defaults: Array<{ key: string; scope: string; value: unknown }> = [
    {
      key: 'company',
      scope: 'company',
      value: {
        invoicePrefix: 'INV',
        invoicePadTo: 4,
        showMrpOnInvoice: true,
      },
    },
    {
      key: 'whatsapp',
      scope: 'whatsapp',
      value: {
        enabled: false,
        apiUrl: env.WHATSAPP_API_URL,
        device: env.WHATSAPP_DEVICE ?? '',
        token: null,
        progressTemplate:
          'Namaste {doctor_name},\n\nYour {scheme_name} progress: {achieved} of {target} ({percent}%).\n{remaining} to go.\n\n- {company_name}',
        achievedTemplate:
          'Congratulations {doctor_name}!\n\nYou have completed {scheme_name} - {achieved} of {target}. Your {reward} is confirmed.\n\n- {company_name}',
        summaryTemplate:
          '{salesperson_name}, scheme summary:\n{achieved} of {target} across {doctor_count} doctors ({percent}%).\n\n- {company_name}',
        summaryNumber: '',
      },
    },
    {
      key: 'sales',
      scope: 'sales',
      value: {
        // The agency edits a line's net rate while billing; MRP is reference only.
        allowNetRateOverride: true,
        defaultQty: 10,
      },
    },
  ];

  for (const row of defaults) {
    await prisma.setting.upsert({
      where: { organizationId_key: { organizationId, key: row.key } },
      update: {},
      create: {
        organizationId,
        key: row.key,
        scope: row.scope,
        value: row.value as never,
      },
    });
  }

  done(`${defaults.length} settings rows (existing values left alone)`);
};

const main = async () => {
  console.log('Bardoli Pharma CRM - foundation seed');

  await syncPermissions();
  const org = await upsertOrganization();
  await syncRoles(org.id);
  await upsertAdmin(org.id);
  await seedSettings(org.id);

  console.log('\nDone. Sample doctors, schemes and medicines are a separate step:');
  console.log('   npm run db:seed:demo --workspace=apps/api\n');
};

main()
  .catch((err) => {
    console.error('\nSeed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
