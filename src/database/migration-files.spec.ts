import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { migrationFilePaths } from './migration-files';

describe('migrationFilePaths', () => {
  it('loads migration files and skips Jest spec files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mtd-migrations-'));
    try {
      writeFileSync(join(dir, '1783100000000-AddAutoChaseSettings.ts'), '');
      writeFileSync(join(dir, '1783100000000-AddAutoChaseSettings.spec.ts'), '');
      writeFileSync(join(dir, '.gitkeep'), '');

      const files = migrationFilePaths(dir).map((file) => file.replace(/\\/g, '/'));
      expect(files.some((file) => file.endsWith('1783100000000-AddAutoChaseSettings.ts'))).toBe(
        true,
      );
      expect(files.some((file) => file.endsWith('.spec.ts'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
