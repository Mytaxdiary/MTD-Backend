import { readdirSync } from 'fs';
import { join } from 'path';

/** TypeORM loads every file in this list as a migration, so skip Jest spec files. */
export function migrationFilePaths(migrationsDir: string): string[] {
  return readdirSync(migrationsDir)
    .filter(
      (name) =>
        (name.endsWith('.ts') || name.endsWith('.js')) &&
        !name.endsWith('.spec.ts') &&
        !name.endsWith('.spec.js') &&
        !name.endsWith('.d.ts'),
    )
    .map((name) => join(migrationsDir, name));
}
