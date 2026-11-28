/**
 * Token payloads and the shape of the signed-in user the panel holds.
 *
 * `tv` is the user's `tokenVersion`. Every access token carries the value it was signed
 * with; the auth middleware compares it to the row. Bumping `User.tokenVersion` therefore
 * kills every outstanding token for that user at once - which is what a password change,
 * a role change or "sign out everywhere" needs.
 */

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: string[];
  isSuperAdmin: boolean;
  tv: number;
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  /** This token's own id - the `RefreshToken` row it belongs to. */
  jti: string;
  /** Rotation family. A reused token revokes the whole family, not just itself. */
  fam: string;
  tv: number;
  iat?: number;
  exp?: number;
}

export const USER_STATUSES = ['ACTIVE', 'INVITED', 'SUSPENDED', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface LoginInput {
  email: string;
  password: string;
  /** Asks for the long refresh lifetime instead of the default. */
  rememberMe?: boolean;
}

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  designation: string | null;
  avatarUrl: string | null;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  roles: string[];
  /** Flattened from the user's roles. Empty for a super admin, who bypasses the check. */
  permissions: string[];
  /** Set when this login belongs to a field executive, for row-level scoping. */
  salespersonId: string | null;
}

export interface LoginResult {
  user: SessionUser;
  accessToken: string;
  /** Seconds until the access token expires, so the panel can refresh before it does. */
  expiresIn: number;
}
