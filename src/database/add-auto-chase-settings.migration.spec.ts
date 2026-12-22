import { AddAutoChaseSettings1783100000000 } from './migrations/1783100000000-AddAutoChaseSettings';

describe('AddAutoChaseSettings migration defaults', () => {
  it('sets existing firms to auto chase off and existing clients to manual', async () => {
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };

    await new AddAutoChaseSettings1783100000000().up(queryRunner as never);

    const sql = queries.join('\n');
    expect(sql).toContain('auto_chase_enabled');
    expect(sql).toContain('DEFAULT 0');
    expect(sql).toContain('chase_frequency_days');
    expect(sql).toContain('DEFAULT 7');
    expect(sql).toContain('chase_mode');
    expect(sql).toContain("DEFAULT 'manual'");
  });

  it('can reverse the chase settings columns', async () => {
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };

    await new AddAutoChaseSettings1783100000000().down(queryRunner as never);

    const sql = queries.join('\n');
    expect(sql).toContain('DROP COLUMN `chase_mode`');
    expect(sql).toContain('DROP COLUMN `chase_frequency_days`');
    expect(sql).toContain('DROP COLUMN `auto_chase_enabled`');
  });
});
