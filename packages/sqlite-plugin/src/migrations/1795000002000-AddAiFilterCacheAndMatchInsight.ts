import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Migration #19:
 * - Creates `ai_filter_verification_cache` (content-addressed LRU cache for two-stage AI matching).
 * - Creates `ai_job_match_record` (per-job AI match score/explain/reason/thinking insight records).
 * Does not touch any existing tables, views or indexes.
 */
export class AddAiFilterCacheAndMatchInsight1795000002000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "ai_filter_verification_cache" (` +
        `"cacheKey" varchar PRIMARY KEY NOT NULL, ` +
        `"stage" varchar NOT NULL, ` +
        `"promptHash" varchar NOT NULL, ` +
        `"model" varchar NOT NULL, ` +
        `"encryptJobId" varchar NOT NULL, ` +
        `"jobHash" varchar NOT NULL, ` +
        `"decisionJson" text NOT NULL, ` +
        `"createdAt" datetime NOT NULL, ` +
        `"lastAccessedAt" datetime NOT NULL)`
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_filter_cache_last_accessed" ` +
        `ON "ai_filter_verification_cache" ("lastAccessedAt")`
    )

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "ai_job_match_record" (` +
        `"id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, ` +
        `"encryptJobId" varchar NOT NULL, ` +
        `"runRecordId" integer, ` +
        `"stage" varchar NOT NULL, ` +
        `"status" varchar NOT NULL, ` +
        `"matchScore" integer NOT NULL, ` +
        `"explain" text NOT NULL, ` +
        `"reason" text NOT NULL, ` +
        `"thinkingContent" text, ` +
        `"model" varchar, ` +
        `"createdAt" datetime NOT NULL)`
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_job_match_job_id" ` +
        `ON "ai_job_match_record" ("encryptJobId", "id")`
    )
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {}
}
