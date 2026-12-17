import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTenantLogo1783000000000 implements MigrationInterface {
  name = 'AddTenantLogo1783000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`tenants\`
        ADD \`logo_storage_path\` VARCHAR(1000) NULL,
        ADD \`logo_mime_type\` VARCHAR(100) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`tenants\`
        DROP COLUMN \`logo_mime_type\`,
        DROP COLUMN \`logo_storage_path\`
    `);
  }
}
