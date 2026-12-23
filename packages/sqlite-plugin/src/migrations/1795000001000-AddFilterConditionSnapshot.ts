import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Migration #18:
 * - Creates `filter_condition_snapshot` table (SHA-256 deduplicated filter condition JSON).
 * - Uses native SQLite `ALTER TABLE ... ADD COLUMN` (never table recreation) so all existing
 *   indexes (`idx_chat_startup_user_date`, `idx_not_suit_user_date`, etc.) remain intact.
 * - Rebuilds `v_chat_startup_log` and `v_mark_as_not_suit_log` explicitly AFTER adding columns.
 */
export class AddFilterConditionSnapshot1795000001000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP VIEW IF EXISTS "v_chat_startup_log"`)
    await queryRunner.query(`DROP VIEW IF EXISTS "v_mark_as_not_suit_log"`)

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "filter_condition_snapshot" (` +
        `"id" varchar PRIMARY KEY NOT NULL, ` +
        `"content" text NOT NULL, ` +
        `"createdAt" datetime NOT NULL)`
    )

    if (await queryRunner.hasTable('chat_startup_log')) {
      if (!(await queryRunner.hasColumn('chat_startup_log', 'filterConditionSnapshotId'))) {
        await queryRunner.query(
          `ALTER TABLE "chat_startup_log" ADD COLUMN "filterConditionSnapshotId" varchar`
        )
      }
    }

    if (await queryRunner.hasTable('mark_as_not_suit_log')) {
      if (!(await queryRunner.hasColumn('mark_as_not_suit_log', 'notSuitReasons'))) {
        await queryRunner.query(
          `ALTER TABLE "mark_as_not_suit_log" ADD COLUMN "notSuitReasons" varchar`
        )
      }
      if (!(await queryRunner.hasColumn('mark_as_not_suit_log', 'filterConditionSnapshotId'))) {
        await queryRunner.query(
          `ALTER TABLE "mark_as_not_suit_log" ADD COLUMN "filterConditionSnapshotId" varchar`
        )
      }
    }

    await queryRunner.query(`CREATE VIEW "v_chat_startup_log" AS SELECT
      job_info.*,
      user_info.name as userName,
      chat_startup_log.date,
      chat_startup_log.filterConditionSnapshotId,
      boss_info.name AS bossName,
      boss_info.title AS bossTitle,
      company_info.name AS companyName
    FROM
      chat_startup_log
      LEFT JOIN job_info ON chat_startup_log.encryptJobId = job_info.encryptJobId
      LEFT JOIN user_info ON chat_startup_log.encryptCurrentUserId = user_info.encryptUserId
      LEFT JOIN boss_info ON boss_info.encryptBossId = job_info.encryptBossId
      LEFT JOIN company_info ON company_info.encryptCompanyId = job_info.encryptCompanyId`)

    await queryRunner.query(`CREATE VIEW "v_mark_as_not_suit_log" AS SELECT
      job_info.*,
      user_info.name as userName,
      mark_as_not_suit_log.date,
      mark_as_not_suit_log.markFrom,
      mark_as_not_suit_log.markReason,
      mark_as_not_suit_log.extInfo,
      mark_as_not_suit_log.notSuitReasons,
      mark_as_not_suit_log.filterConditionSnapshotId,
      boss_info.name AS bossName,
      company_info.name AS companyName
    FROM
      mark_as_not_suit_log
      LEFT JOIN job_info ON mark_as_not_suit_log.encryptJobId = job_info.encryptJobId
      LEFT JOIN user_info ON mark_as_not_suit_log.encryptCurrentUserId = user_info.encryptUserId
      LEFT JOIN boss_info ON boss_info.encryptBossId = job_info.encryptBossId
      LEFT JOIN company_info ON company_info.encryptCompanyId = job_info.encryptCompanyId`)
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {}
}
