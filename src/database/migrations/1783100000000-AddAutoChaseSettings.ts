import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAutoChaseSettings1783100000000 implements MigrationInterface {
  name = 'AddAutoChaseSettings1783100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`tenants\`
        ADD \`auto_chase_enabled\` tinyint NOT NULL DEFAULT 0,
        ADD \`chase_frequency_days\` int NOT NULL DEFAULT 7
    `);
    await queryRunner.query(`
      ALTER TABLE \`clients\`
        ADD \`chase_mode\` varchar(16) NOT NULL DEFAULT 'manual'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`clients\` DROP COLUMN \`chase_mode\``);
    await queryRunner.query(`
      ALTER TABLE \`tenants\`
        DROP COLUMN \`chase_frequency_days\`,
        DROP COLUMN \`auto_chase_enabled\`
    `);
  }
}
