import { registerAs } from '@nestjs/config';

export default registerAs('app', () => ({
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3500', 10),
  frontendUrl: process.env.FRONTEND_URL,
  corsExtraOrigins: process.env.CORS_EXTRA_ORIGINS,
  throttleTtl: parseInt(process.env.THROTTLE_TTL || '60', 10),
  throttleLimit: parseInt(process.env.THROTTLE_LIMIT || '100', 10),
  bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS || '12', 10),
  /** Optional secret for SkipThrottle load-test route (header x-load-test-secret). */
  loadTestSecret: (process.env.LOAD_TEST_SECRET || '').trim(),
}));
