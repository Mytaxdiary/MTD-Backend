/**
 * Auth response types — aligned with the frontend authService.ts shapes:
 *   AuthUser  → { id, name, email, firmName }
 *   AuthResponse → { accessToken, refreshToken, user }
 */

import type { AppRole, StaffPermissions } from '../../users/permissions';

export interface AuthUserResponse {
  id: string;
  /** Full name: firstName + lastName */
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  /** Maps from practiceName sent at registration */
  firmName: string;
  isEmailVerified: boolean;
  tenantId: string | null;
  mfaEnabled?: boolean;
  role: AppRole;
  permissions: StaffPermissions;
  /** Firm billing lifecycle — from tenant (null for platform admins). */
  billingStatus?: string | null;
  /** ISO timestamp when free trial ends — only set while on trial. */
  trialEndsAt?: string | null;
  /**
   * Owner-only: firm contact/address (or placeholder Google firm name) still incomplete.
   * Used to show a complete-firm-details banner in the firm app.
   */
  needsFirmDetails?: boolean;
  /**
   * Owner-only: firm Gmail or Outlook is not connected yet.
   * Used to require mailbox connect after signup.
   */
  needsMailboxConnection?: boolean;
  /** True when the firm Gmail or Outlook mailbox is connected. */
  firmMailboxConnected?: boolean;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  user: AuthUserResponse;
  /** True when the user has MFA enabled — full tokens are NOT issued yet. */
  requiresMfa?: boolean;
  /** Short-lived JWT exchanged for full tokens after TOTP verification. */
  mfaToken?: string;
}

export interface TokensResponse {
  accessToken: string;
  refreshToken: string;
  /** ISO timestamp — when the access JWT expires (for proactive client refresh). */
  accessTokenExpiresAt: string;
}

export interface SessionResponse {
  user: AuthUserResponse;
  accessTokenExpiresAt: string;
  /** True when new cookies were issued (access was expired or near expiry). */
  refreshed: boolean;
}
