import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserHasPassword1782900000000 implements MigrationInterface {
  name = 'AddUserHasPassword1782900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`users\`
        ADD \`has_password\` tinyint NOT NULL DEFAULT 1
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`users\`
        DROP COLUMN \`has_password\`
    `);
  }
}
