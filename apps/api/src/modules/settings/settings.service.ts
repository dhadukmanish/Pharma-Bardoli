/**
 * Settings → Company: the agency's own details and its logo.
 *
 * This is what makes the panel the agency's rather than ours. The sidebar, the login page
 * and anything printed read the name and the logo from here; nothing about the brand is
 * hardcoded in the web app.
 *
 * `GET /settings/branding` is deliberately open to any signed-in user, because the shell
 * renders it before the user has reached any module.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../lib/env';
import { badRequest } from '../../lib/http';
import { diffFields, recordAudit } from '../../lib/audit';
import type { AuthContext } from '../../middleware/auth';
import type { CompanyInput, SalesSettingsInput } from './settings.schema';

export const LOGO_DIR = path.join(env.UPLOADS_DIR, 'branding');

const orgOf = (organizationId: string) =>
  prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });

export const getCompany = async (auth: AuthContext) => {
  const org = await orgOf(auth.organizationId);
  return {
    id: org.id,
    code: org.code,
    name: org.name,
    legalName: org.legalName,
    email: org.email,
    phone: org.phone,
    website: org.website,
    logoUrl: org.logoUrl,
    addressLine1: org.addressLine1,
    addressLine2: org.addressLine2,
    city: org.city,
    state: org.state,
    pincode: org.pincode,
    country: org.country,
    gstin: org.gstin,
    pan: org.pan,
    drugLicenceNo: org.drugLicenceNo,
    currency: org.currency,
    timezone: org.timezone,
    fiscalYearStartMonth: org.fiscalYearStartMonth,
  };
};

/**
 * Just enough for the sidebar and the sign-in page. Public - see the note on the route.
 *
 * Takes no organisation id because the caller may not be signed in and there is one
 * agency. If this ever becomes genuinely multi-tenant, branding has to be resolved from
 * the hostname, not from a parameter the caller supplies.
 */
export const getPublicBranding = async () => {
  const org = await prisma.organization.findFirst({
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { name: true, logoUrl: true, city: true, state: true },
  });
  if (!org) return { name: 'Pharma CRM', logoUrl: null, location: null };

  return {
    name: org.name,
    logoUrl: org.logoUrl,
    // "Bardoli, Gujarat" under the name in the sidebar, as the mockup had it.
    location: [org.city, org.state].filter(Boolean).join(', ') || null,
  };
};

export const saveCompany = async (auth: AuthContext, input: CompanyInput, req: Request) => {
  const before = await orgOf(auth.organizationId);

  const after = await prisma.organization.update({
    where: { id: auth.organizationId },
    data: {
      name: input.name,
      legalName: input.legalName,
      email: input.email,
      phone: input.phone,
      website: input.website,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      gstin: input.gstin,
      pan: input.pan,
      drugLicenceNo: input.drugLicenceNo,
      ...(input.fiscalYearStartMonth
        ? { fiscalYearStartMonth: input.fiscalYearStartMonth }
        : {}),
    },
  });

  const pick = (o: typeof before) => ({
    name: o.name,
    legalName: o.legalName,
    email: o.email,
    phone: o.phone,
    gstin: o.gstin,
    pan: o.pan,
    drugLicenceNo: o.drugLicenceNo,
    city: o.city,
    pincode: o.pincode,
  });

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Organization',
    entityId: after.id,
    entityLabel: after.name,
    oldValues: pick(before),
    newValues: pick(after),
    changedFields: diffFields(pick(before), pick(after)),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return getCompany(auth);
};

/**
 * Stores an uploaded logo and points the organisation at it.
 *
 * The file is written under `UPLOADS_DIR`, never into the repository - in production that
 * is `/var/lib/pharma/uploads`, so a release can never delete the agency's logo. The name
 * is a uuid rather than the uploaded one: an uploaded filename is attacker-controlled text
 * and has no business becoming a path.
 */
export const saveLogo = async (
  auth: AuthContext,
  file: { buffer: Buffer; mimetype: string; size: number } | undefined,
  req: Request,
) => {
  if (!file) throw badRequest('Choose an image file');

  const EXT: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
  };
  const ext = EXT[file.mimetype];
  if (!ext) throw badRequest('The logo must be a PNG, JPG, WebP or SVG image');
  if (file.size > 2 * 1024 * 1024) throw badRequest('The logo must be under 2 MB');

  await fs.mkdir(LOGO_DIR, { recursive: true });

  const name = `logo-${randomUUID()}${ext}`;
  await fs.writeFile(path.join(LOGO_DIR, name), file.buffer);

  const before = await orgOf(auth.organizationId);
  const logoUrl = `/uploads/branding/${name}`;

  await prisma.organization.update({
    where: { id: auth.organizationId },
    data: { logoUrl },
  });

  // The old file is removed only after the new one is saved and pointed at, so a failure
  // anywhere above leaves the agency with the logo they had.
  if (before.logoUrl?.startsWith('/uploads/branding/')) {
    const old = path.join(env.UPLOADS_DIR, before.logoUrl.replace('/uploads/', ''));
    await fs.rm(old, { force: true }).catch(() => {
      /* a logo that cannot be deleted is not worth failing the upload over */
    });
  }

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Organization',
    entityId: auth.organizationId,
    entityLabel: before.name,
    oldValues: { logoUrl: before.logoUrl },
    newValues: { logoUrl },
    changedFields: ['logoUrl'],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { logoUrl };
};

export const removeLogo = async (auth: AuthContext, req: Request) => {
  const before = await orgOf(auth.organizationId);
  if (!before.logoUrl) return { logoUrl: null };

  await prisma.organization.update({
    where: { id: auth.organizationId },
    data: { logoUrl: null },
  });

  if (before.logoUrl.startsWith('/uploads/branding/')) {
    const old = path.join(env.UPLOADS_DIR, before.logoUrl.replace('/uploads/', ''));
    await fs.rm(old, { force: true }).catch(() => {});
  }

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Organization',
    entityId: auth.organizationId,
    entityLabel: before.name,
    oldValues: { logoUrl: before.logoUrl },
    newValues: { logoUrl: null },
    changedFields: ['logoUrl'],
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  return { logoUrl: null };
};

// ---------------------------------------------------------------- sales settings

const SALES_KEY = 'sales';
const COMPANY_KEY = 'company';

export const getSalesSettings = async (auth: AuthContext) => {
  const [sales, company] = await Promise.all([
    prisma.setting.findUnique({
      where: { organizationId_key: { organizationId: auth.organizationId, key: SALES_KEY } },
    }),
    prisma.setting.findUnique({
      where: { organizationId_key: { organizationId: auth.organizationId, key: COMPANY_KEY } },
    }),
  ]);

  const s = (sales?.value ?? {}) as Record<string, unknown>;
  const c = (company?.value ?? {}) as Record<string, unknown>;

  return {
    invoicePrefix: typeof c.invoicePrefix === 'string' ? c.invoicePrefix : 'INV',
    invoicePadTo: typeof c.invoicePadTo === 'number' ? c.invoicePadTo : 4,
    allowNetRateOverride: s.allowNetRateOverride !== false,
    defaultQty: typeof s.defaultQty === 'number' ? s.defaultQty : 10,
  };
};

export const saveSalesSettings = async (
  auth: AuthContext,
  input: SalesSettingsInput,
  req: Request,
) => {
  const before = await getSalesSettings(auth);

  // Numbering lives on the `company` row because that is where the sequence reads it from
  // (see sales.service.ts → numberingFor). Keep the two in step.
  await prisma.setting.upsert({
    where: { organizationId_key: { organizationId: auth.organizationId, key: COMPANY_KEY } },
    create: {
      organizationId: auth.organizationId,
      key: COMPANY_KEY,
      scope: 'company',
      value: {
        invoicePrefix: input.invoicePrefix,
        invoicePadTo: input.invoicePadTo,
      } as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: {
        invoicePrefix: input.invoicePrefix,
        invoicePadTo: input.invoicePadTo,
      } as unknown as Prisma.InputJsonValue,
      updatedById: auth.userId,
    },
  });

  await prisma.setting.upsert({
    where: { organizationId_key: { organizationId: auth.organizationId, key: SALES_KEY } },
    create: {
      organizationId: auth.organizationId,
      key: SALES_KEY,
      scope: 'sales',
      value: {
        allowNetRateOverride: input.allowNetRateOverride,
        defaultQty: input.defaultQty,
      } as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: {
        allowNetRateOverride: input.allowNetRateOverride,
        defaultQty: input.defaultQty,
      } as unknown as Prisma.InputJsonValue,
      updatedById: auth.userId,
    },
  });

  const after = await getSalesSettings(auth);

  await recordAudit({
    organizationId: auth.organizationId,
    action: 'UPDATE',
    entityType: 'Setting',
    entityLabel: 'Sales & numbering',
    oldValues: before,
    newValues: after,
    changedFields: diffFields(before, after),
    actorId: auth.userId,
    actorEmail: auth.email,
    req,
  });

  /**
   * Changing the prefix does NOT renumber anything already issued, and the sequence for a
   * prefix that has not been used yet starts at 1 - so the panel warns rather than the
   * agency discovering a second INV-...-0001 next April.
   */
  const existingSequences = await prisma.numberSequence.findMany({
    where: { organizationId: auth.organizationId },
    select: { prefix: true, fiscalYear: true, nextValue: true },
  });

  return {
    settings: after,
    prefixChanged: before.invoicePrefix !== after.invoicePrefix,
    existingSequences,
  };
};
