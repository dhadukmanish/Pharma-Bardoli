/**
 * The whole authorization surface of this app, in one object literal.
 *
 * `MODULE_PERMISSIONS` is the source of truth. Everything else here is *derived* from it:
 * the module keys, the permission strings, the union type the guards are written against.
 * Add a module by adding one line; the types, the nav guard, the route guard and the seed
 * script all follow from it.
 *
 * The seed script populates and prunes the `Permission` table from `ALL_PERMISSIONS`.
 * Never insert or edit a `Permission` row by hand - the next seed would delete it.
 */

export const ACTIONS = [
  'view',
  'create',
  'update',
  'delete',
  'export',
  'import',
  'approve',
  'assign',
  'manage',
] as const;

export type ActionKey = (typeof ACTIONS)[number];

const CRUD = ['view', 'create', 'update', 'delete'] as const;

export const MODULE_PERMISSIONS = {
  dashboard: ['view', 'export'],

  // Account Master
  salespersons: [...CRUD, 'export'],
  doctors: [...CRUD, 'export', 'import'],
  schemes: [...CRUD],

  // Dr. Chosen Scheme - 'assign' is joining a doctor to a scheme, which is a different
  // thing from editing the scheme itself and is given to field staff more freely.
  doctor_schemes: ['view', 'assign', 'update', 'delete', 'export'],

  medicines: [...CRUD, 'export', 'import'],
  sales: [...CRUD, 'export'],

  // Administration
  users: [...CRUD, 'export'],
  roles: [...CRUD],
  audit_logs: ['view', 'export'],
  company_settings: ['view', 'update', 'manage'],

  // The WhatsApp token spends the agency's credits, so it is its own module rather than
  // part of company_settings. 'manage' covers saving the token and sending a test.
  whatsapp: ['view', 'manage'],
} as const satisfies Record<string, readonly ActionKey[]>;

export type ModuleKey = keyof typeof MODULE_PERMISSIONS;

export type PermissionKey = {
  [M in ModuleKey]: `${M}:${(typeof MODULE_PERMISSIONS)[M][number]}`;
}[ModuleKey];

export const MODULE_KEYS = Object.keys(MODULE_PERMISSIONS) as ModuleKey[];

export const ALL_PERMISSIONS: PermissionKey[] = MODULE_KEYS.flatMap((m) =>
  MODULE_PERMISSIONS[m].map((a) => `${m}:${a}` as PermissionKey),
);

export const permissionKey = <M extends ModuleKey>(
  module: M,
  action: (typeof MODULE_PERMISSIONS)[M][number],
): PermissionKey => `${module}:${action}` as PermissionKey;

export const SYSTEM_ROLES = ['super_admin', 'admin', 'manager', 'salesperson'] as const;
export type SystemRoleSlug = (typeof SYSTEM_ROLES)[number];

/**
 * What each seeded role starts with. `super_admin` is absent on purpose: a super admin
 * bypasses every permission check via `User.isSuperAdmin`, so giving it rows would only
 * be a second, drifting copy of the same answer.
 *
 * A salesperson sees the masters but cannot change them, and enters sales. Row-level
 * scoping - a salesperson seeing only their own doctors - is a separate concern from
 * these permissions and is enforced in the service layer.
 */
export const ROLE_PRESETS: Record<Exclude<SystemRoleSlug, 'super_admin'>, PermissionKey[]> = {
  admin: [...ALL_PERMISSIONS],

  manager: [
    'dashboard:view',
    'dashboard:export',
    'salespersons:view',
    'salespersons:create',
    'salespersons:update',
    'salespersons:export',
    'doctors:view',
    'doctors:create',
    'doctors:update',
    'doctors:export',
    'doctors:import',
    'schemes:view',
    'schemes:create',
    'schemes:update',
    'doctor_schemes:view',
    'doctor_schemes:assign',
    'doctor_schemes:update',
    'doctor_schemes:export',
    'medicines:view',
    'medicines:create',
    'medicines:update',
    'medicines:export',
    'sales:view',
    'sales:create',
    'sales:update',
    'sales:export',
    'audit_logs:view',
    'company_settings:view',
    'whatsapp:view',
  ],

  salesperson: [
    'dashboard:view',
    'salespersons:view',
    'doctors:view',
    'doctors:create',
    'doctors:update',
    'schemes:view',
    'doctor_schemes:view',
    'doctor_schemes:assign',
    'medicines:view',
    'sales:view',
    'sales:create',
  ],
};
