import { MigrationInterface, QueryRunner } from 'typeorm'
import { maskApiSecret, getModelHashId } from '@geekgeekrun/utils/api-secret.cjs'

interface LegacyUsageRow {
  id: number
  providerCompleteApiUrl: string
  model: string
  providerApiSecret: string | null
}

/**
 * Migration #17: create `llm_model` registry table, attach `modelHashId` to
 * `llm_model_usage_record`, and irreversibly mask legacy plaintext API secrets.
 */
export class AddLlmModelTableAndHash1795000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "llm_model" (` +
        `"modelHashId" varchar PRIMARY KEY NOT NULL, ` +
        `"providerCompleteApiUrl" varchar NOT NULL, ` +
        `"model" varchar NOT NULL, ` +
        `"providerApiSecret" varchar, ` +
        `"friendlyName" varchar);`
    )

    if (
      (await queryRunner.hasTable('llm_model_usage_record')) &&
      !(await queryRunner.hasColumn('llm_model_usage_record', 'modelHashId'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "llm_model_usage_record" ADD COLUMN "modelHashId" varchar;`
      )
    }
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_llm_model_usage_record_modelHashId" ` +
        `ON "llm_model_usage_record" ("modelHashId");`
    )

    if (await queryRunner.hasTable('llm_model_usage_record')) {
      const rows = (await queryRunner.query(
        `SELECT "id", "providerCompleteApiUrl", "model", "providerApiSecret" ` +
          `FROM "llm_model_usage_record" WHERE "modelHashId" IS NULL;`
      )) as LegacyUsageRow[]

      const registered = new Set<string>()
      for (const row of rows) {
        const modelHashId = getModelHashId(
          row.providerCompleteApiUrl,
          row.providerApiSecret,
          row.model
        )
        const maskedSecret =
          row.providerApiSecret == null ? null : maskApiSecret(row.providerApiSecret)

        if (!registered.has(modelHashId)) {
          await queryRunner.query(
            `INSERT OR IGNORE INTO "llm_model" ` +
              `("modelHashId", "providerCompleteApiUrl", "model", "providerApiSecret", "friendlyName") ` +
              `VALUES (?, ?, ?, ?, NULL);`,
            [modelHashId, row.providerCompleteApiUrl, row.model, maskedSecret]
          )
          registered.add(modelHashId)
        }

        await queryRunner.query(
          `UPDATE "llm_model_usage_record" SET "modelHashId" = ?, "providerApiSecret" = ? WHERE "id" = ?;`,
          [modelHashId, maskedSecret, row.id]
        )
      }
    }

    await queryRunner.query(`DROP VIEW IF EXISTS "v_llm_model_usage_record";`)
    await queryRunner.query(
      `CREATE VIEW "v_llm_model_usage_record" AS ` +
        `SELECT u.*, m."friendlyName" AS "modelFriendlyName" ` +
        `FROM "llm_model_usage_record" u ` +
        `LEFT JOIN "llm_model" m ON m."modelHashId" = u."modelHashId";`
    )
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {}
}
