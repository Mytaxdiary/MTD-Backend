import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  // Application
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3000),

  // Database
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().default(3306),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').optional(),
  DB_NAME: Joi.string().required(),
  DATABASE_URL: Joi.string().uri().optional(),

  // App
  FRONTEND_URL: Joi.string().uri().default('http://localhost:3000'),
  // Temporary extra CORS origins, comma-separated. Remove after local FE testing.
  CORS_EXTRA_ORIGINS: Joi.string().allow('').optional(),

  // Rate limiting
  THROTTLE_TTL: Joi.number().default(60),
  THROTTLE_LIMIT: Joi.number().default(100),

  // Security
  BCRYPT_ROUNDS: Joi.number().min(10).max(14).default(12),

  // Mail / SMTP (optional — falls back to console logging if not set)
  MAIL_HOST: Joi.string().optional(),
  MAIL_PORT: Joi.number().default(587),
  MAIL_SECURE: Joi.boolean().default(false),
  MAIL_USER: Joi.string().optional(),
  MAIL_PASS: Joi.string().optional(),
  MAIL_FROM: Joi.string().email().optional(),
  MAIL_FROM_NAME: Joi.string().optional(),
  ENQUIRY_NOTIFY_EMAIL: Joi.string().email().optional(),

  // Auto-chase cron (emails clients daily at 08:00 UTC). Opt-in.
  CHASE_CRON_ENABLED: Joi.string().valid('true', 'false').default('false'),

  // HMRC OAuth (optional — app works without it, HMRC section just shows not-configured state)
  HMRC_BASE_URL: Joi.string().uri().optional(),
  HMRC_AUTH_BASE_URL: Joi.string().uri().optional(),
  HMRC_CLIENT_ID: Joi.string().optional(),
  HMRC_CLIENT_SECRET: Joi.string().optional(),
  HMRC_REDIRECT_URI: Joi.string().uri().optional(),
  HMRC_SCOPE: Joi.string().optional(),
  // 64-char hex = 32-byte AES key (HMRC tokens + TOTP)
  HMRC_ENCRYPTION_KEY: Joi.string().length(64).required(),

  // Agent mailbox OAuth tokens (do not rely on HMRC key fallback)
  EMAIL_ENCRYPTION_KEY: Joi.string().length(64).required(),
  GOOGLE_CLIENT_ID: Joi.string().optional(),
  GOOGLE_CLIENT_SECRET: Joi.string().optional(),
  GOOGLE_REDIRECT_URI: Joi.string().uri().optional(),
  GOOGLE_EMAIL_SCOPE: Joi.string().optional(),
  MICROSOFT_CLIENT_ID: Joi.string().optional(),
  MICROSOFT_CLIENT_SECRET: Joi.string().optional(),
  MICROSOFT_REDIRECT_URI: Joi.string().uri().optional(),
  MICROSOFT_TENANT: Joi.string().optional(),
  MICROSOFT_EMAIL_SCOPE: Joi.string().optional(),

  // Firm Login with Google / Microsoft (OIDC) — separate from mailbox OAuth above
  GOOGLE_LOGIN_CLIENT_ID: Joi.string().allow('').optional(),
  GOOGLE_LOGIN_CLIENT_SECRET: Joi.string().allow('').optional(),
  GOOGLE_LOGIN_REDIRECT_URI: Joi.string().uri().allow('').optional(),
  GOOGLE_LOGIN_SCOPE: Joi.string().allow('').optional(),
  MICROSOFT_LOGIN_CLIENT_ID: Joi.string().allow('').optional(),
  MICROSOFT_LOGIN_CLIENT_SECRET: Joi.string().allow('').optional(),
  MICROSOFT_LOGIN_REDIRECT_URI: Joi.string().uri().allow('').optional(),
  MICROSOFT_LOGIN_TENANT: Joi.string().allow('').optional(),
  MICROSOFT_LOGIN_SCOPE: Joi.string().allow('').optional(),

  // Auth — JWT (required: auth module is now active)
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default('15m'),
  // Client portal tokens — separate from agent JWT_SECRET
  PORTAL_JWT_SECRET: Joi.string().min(16).required(),
  REFRESH_TOKEN_SECRET: Joi.string().min(16).required(),
  REFRESH_TOKEN_EXPIRES_IN: Joi.string().default('7d'),

  // Billing / Stripe — required whenever billing is on (local + production).
  // Opt out only with BILLING_ENABLED=false. NODE_ENV=test keeps keys optional for CI.
  BILLING_ENABLED: Joi.string().valid('true', 'false').default('true'),
  STRIPE_SECRET_KEY: Joi.when('BILLING_ENABLED', {
    is: 'false',
    then: Joi.string().allow('').optional(),
    otherwise: Joi.when('NODE_ENV', {
      is: 'test',
      then: Joi.string().allow('').optional(),
      otherwise: Joi.string().trim().min(1).required(),
    }),
  }),
  STRIPE_WEBHOOK_SECRET: Joi.when('BILLING_ENABLED', {
    is: 'false',
    then: Joi.string().allow('').optional(),
    otherwise: Joi.when('NODE_ENV', {
      is: 'test',
      then: Joi.string().allow('').optional(),
      otherwise: Joi.string().trim().min(1).required(),
    }),
  }),
  STRIPE_PRICE_BASE_ID: Joi.when('BILLING_ENABLED', {
    is: 'false',
    then: Joi.string().allow('').optional(),
    otherwise: Joi.when('NODE_ENV', {
      is: 'test',
      then: Joi.string().allow('').optional(),
      otherwise: Joi.string().trim().min(1).required(),
    }),
  }),
  STRIPE_PRICE_EXTRA_ID: Joi.when('BILLING_ENABLED', {
    is: 'false',
    then: Joi.string().allow('').optional(),
    otherwise: Joi.when('NODE_ENV', {
      is: 'test',
      then: Joi.string().allow('').optional(),
      otherwise: Joi.string().trim().min(1).required(),
    }),
  }),

  // Cal.com booking webhooks (optional until wired in Cal.com dashboard)
  CALCOM_WEBHOOK_SECRET: Joi.string().allow('').optional(),

  // Optional: enables GET /health/load-test when set (header x-load-test-secret)
  LOAD_TEST_SECRET: Joi.string().allow('').optional(),

  // Cloudflare Turnstile — when set, email/password login+register require captchaToken
  TURNSTILE_SECRET_KEY: Joi.string().allow('').optional(),
  TURNSTILE_VERIFY_URL: Joi.string().uri().allow('').optional(),

  // Hetzner Object Storage (S3) — empty = local uploads/ disk fallback
  S3_ENDPOINT: Joi.string().uri().allow('').optional(),
  S3_REGION: Joi.string().allow('').optional(),
  S3_BUCKET: Joi.string().allow('').optional(),
  S3_ACCESS_KEY: Joi.string().allow('').optional(),
  S3_SECRET_KEY: Joi.string().allow('').optional(),
  S3_ACCESS_KEY_ID: Joi.string().allow('').optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().allow('').optional(),
  S3_FORCE_PATH_STYLE: Joi.string().valid('true', 'false').optional(),
});
