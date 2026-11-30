/**
 * Idempotent outreach CRM seed (sequences, handbook templates, rules).
 * Safe to re-run: SQL uses ON DUPLICATE KEY UPDATE for subjects/bodies.
 *
 * Usage (uses DB_* from .env, same as migrations):
 *   npm run seed:outreach
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import * as dotenv from 'dotenv';
import { createConnection } from 'mysql2/promise';

dotenv.config({ path: join(process.cwd(), '.env') });

async function seedOutreach(): Promise<void> {
  const host = process.env.DB_HOST || 'localhost';
  const port = parseInt(process.env.DB_PORT || '3306', 10);
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_NAME;

  if (!user || !database) {
    console.error('DB_USER and DB_NAME are required in .env');
    process.exitCode = 1;
    return;
  }

  const sqlPath = join(__dirname, 'sql', 'outreach_002_seed_sequences_templates.sql');
  const sql = readFileSync(sqlPath, 'utf8');

  const conn = await createConnection({
    host,
    port,
    user,
    password,
    database,
    multipleStatements: true,
  });

  try {
    await conn.query(sql);
    console.log('Outreach seed applied (idempotent). Templates/sequences refreshed where needed.');
  } finally {
    await conn.end();
  }
}

seedOutreach().catch((err) => {
  console.error('Outreach seed failed:', err);
  process.exitCode = 1;
});
