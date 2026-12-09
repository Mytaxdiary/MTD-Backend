import { registerAs } from '@nestjs/config';

/**
 * Firm login social OIDC clients (separate from mailbox Gmail/Outlook OAuth).
 * Optional until Login with Google/Microsoft is wired; empty values disable start routes later.
 */
export default registerAs('socialAuth', () => ({
  google: {
    clientId: (process.env.GOOGLE_LOGIN_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_LOGIN_CLIENT_SECRET || '').trim(),
    redirectUri:
      (process.env.GOOGLE_LOGIN_REDIRECT_URI || '').trim() ||
      'http://localhost:3500/api/v1/auth/google/callback',
    /** Space-separated OpenID scopes for Sign in with Google */
    scope: (process.env.GOOGLE_LOGIN_SCOPE || 'openid email profile').trim(),
  },
  microsoft: {
    clientId: (process.env.MICROSOFT_LOGIN_CLIENT_ID || '').trim(),
    clientSecret: (process.env.MICROSOFT_LOGIN_CLIENT_SECRET || '').trim(),
    redirectUri:
      (process.env.MICROSOFT_LOGIN_REDIRECT_URI || '').trim() ||
      'http://localhost:3500/api/v1/auth/microsoft/callback',
    tenant: (process.env.MICROSOFT_LOGIN_TENANT || 'common').trim(),
    scope: (process.env.MICROSOFT_LOGIN_SCOPE || 'openid email profile offline_access').trim(),
  },
}));
