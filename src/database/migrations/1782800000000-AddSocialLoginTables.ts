import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSocialLoginTables1782800000000 implements MigrationInterface {
  name = 'AddSocialLoginTables1782800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`user_social_accounts\` (
        \`id\` varchar(36) NOT NULL,
        \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        \`deletedAt\` datetime(6) NULL,
        \`user_id\` varchar(36) NOT NULL,
        \`provider\` varchar(32) NOT NULL,
        \`provider_user_id\` varchar(255) NOT NULL,
        \`issuer\` varchar(255) NOT NULL,
        \`microsoft_tid\` varchar(64) NULL,
        \`email\` varchar(255) NULL,
        \`linked_at\` datetime NOT NULL,
        \`last_login_at\` datetime NULL,
        INDEX \`IDX_user_social_accounts_user\` (\`user_id\`),
        UNIQUE INDEX \`UQ_user_social_provider_subject\` (\`provider\`, \`provider_user_id\`),
        UNIQUE INDEX \`UQ_user_social_user_provider\` (\`user_id\`, \`provider\`),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB
    `);

    await queryRunner.query(`
      ALTER TABLE \`user_social_accounts\`
      ADD CONSTRAINT \`FK_user_social_accounts_user\`
      FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`
      CREATE TABLE \`oauth_transactions\` (
        \`id\` varchar(36) NOT NULL,
        \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        \`deletedAt\` datetime(6) NULL,
        \`provider\` varchar(32) NOT NULL,
        \`purpose\` varchar(16) NOT NULL,
        \`state\` varchar(128) NOT NULL,
        \`code_verifier\` varchar(128) NOT NULL,
        \`nonce\` varchar(128) NULL,
        \`return_path\` varchar(512) NULL,
        \`user_id\` varchar(36) NULL,
        \`expires_at\` datetime NOT NULL,
        \`consumed_at\` datetime NULL,
        UNIQUE INDEX \`UQ_oauth_transactions_state\` (\`state\`),
        INDEX \`IDX_oauth_transactions_expires\` (\`expires_at\`),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB
    `);

    await queryRunner.query(`
      ALTER TABLE \`oauth_transactions\`
      ADD CONSTRAINT \`FK_oauth_transactions_user\`
      FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`oauth_transactions\` DROP FOREIGN KEY \`FK_oauth_transactions_user\``,
    );
    await queryRunner.query(`DROP TABLE \`oauth_transactions\``);
    await queryRunner.query(
      `ALTER TABLE \`user_social_accounts\` DROP FOREIGN KEY \`FK_user_social_accounts_user\``,
    );
    await queryRunner.query(`DROP TABLE \`user_social_accounts\``);
  }
}
