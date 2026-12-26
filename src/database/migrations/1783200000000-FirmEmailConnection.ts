import { MigrationInterface, QueryRunner } from 'typeorm';

export class FirmEmailConnection1783200000000 implements MigrationInterface {
  name = 'FirmEmailConnection1783200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE ec FROM \`email_connections\` ec
      INNER JOIN (
        SELECT tenant_id, keep_id FROM (
          SELECT
            ranked.tenant_id,
            SUBSTRING_INDEX(
              GROUP_CONCAT(ranked.id ORDER BY ranked.is_active DESC, ranked.is_owner DESC, ranked.connected_at DESC),
              ',',
              1
            ) AS keep_id
          FROM (
            SELECT
              ec2.id,
              ec2.tenant_id,
              ec2.connected_at,
              CASE WHEN ec2.deletedAt IS NULL THEN 1 ELSE 0 END AS is_active,
              CASE WHEN r.name = 'owner' THEN 1 ELSE 0 END AS is_owner
            FROM \`email_connections\` ec2
            LEFT JOIN \`users\` u ON u.id = ec2.user_id
            LEFT JOIN \`roles\` r ON r.id = u.role_id
          ) ranked
          GROUP BY ranked.tenant_id
        ) picked
      ) keep ON keep.tenant_id = ec.tenant_id
      WHERE ec.id <> keep.keep_id
    `);

    await queryRunner.query(
      `ALTER TABLE \`email_connections\` DROP INDEX \`UQ_email_connections_user_id\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`email_connections\` ADD UNIQUE INDEX \`UQ_email_connections_tenant_id\` (\`tenant_id\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`email_connections\` DROP INDEX \`UQ_email_connections_tenant_id\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`email_connections\` ADD UNIQUE INDEX \`UQ_email_connections_user_id\` (\`user_id\`)`,
    );
  }
}
