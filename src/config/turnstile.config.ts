import { registerAs } from '@nestjs/config';

/**
 * Cloudflare Turnstile (CAPTCHA) for email/password auth paths.
 * Empty secret = verification skipped (local CI / optional disable).
 */
export default registerAs('turnstile', () => ({
  secretKey: (process.env.TURNSTILE_SECRET_KEY || '').trim(),
  verifyUrl:
    (process.env.TURNSTILE_VERIFY_URL || '').trim() ||
    'https://challenges.cloudflare.com/turnstile/v0/siteverify',
}));
