import { registerAs } from '@nestjs/config';

/**
 * Hetzner Object Storage (S3-compatible). When endpoint+bucket+keys are set,
 * portal files go to the bucket; otherwise local `uploads/` disk fallback.
 */
export default registerAs('storage', () => ({
  endpoint: (process.env.S3_ENDPOINT || '').trim(),
  region: (process.env.S3_REGION || 'nbg1').trim(),
  bucket: (process.env.S3_BUCKET || '').trim(),
  accessKey: (process.env.S3_ACCESS_KEY || process.env.S3_ACCESS_KEY_ID || '').trim(),
  secretKey: (process.env.S3_SECRET_KEY || process.env.S3_SECRET_ACCESS_KEY || '').trim(),
  forcePathStyle: (process.env.S3_FORCE_PATH_STYLE || 'true').toLowerCase() !== 'false',
}));
