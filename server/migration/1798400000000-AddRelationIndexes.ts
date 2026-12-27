import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRelationIndexes1798400000000 implements MigrationInterface {
  name = 'AddRelationIndexes1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_season_mediaId" ON "season" ("mediaId")`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_season_request_requestId" ON "season_request" ("requestId")`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_media_request_mediaId" ON "media_request" ("mediaId")`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_media_request_requestedById" ON "media_request" ("requestedById")`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_issue_mediaId" ON "issue" ("mediaId")`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_issue_mediaId"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_media_request_requestedById"`
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_media_request_mediaId"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_season_request_requestId"`
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_season_mediaId"`);
  }
}
