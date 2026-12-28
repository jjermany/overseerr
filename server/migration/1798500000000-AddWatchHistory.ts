import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWatchHistory1798500000000 implements MigrationInterface {
  name = 'AddWatchHistory1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "watch_history" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "tracearrId" varchar NOT NULL, "username" varchar NOT NULL, "mediaId" integer, "is4k" boolean NOT NULL DEFAULT (0), "mediaType" varchar NOT NULL, "title" varchar, "year" integer, "seasonNumber" integer, "episodeNumber" integer, "ratingKey" varchar, "watched" boolean NOT NULL DEFAULT (0), "startedAt" datetime NOT NULL, CONSTRAINT "UQ_watch_history_tracearrId" UNIQUE ("tracearrId"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c4cccfd2f3262c8855d040bb85" ON "watch_history" ("username")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_70e826c71cbd3eb5f0fb73080e" ON "watch_history" ("mediaId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_496422e8a1a64ce3af8cd33b7e" ON "watch_history" ("startedAt")`
    );
    await queryRunner.query(
      `CREATE TABLE "series_episode_count" ("tmdbId" integer PRIMARY KEY NOT NULL, "airedEpisodes" integer NOT NULL, "checkedAt" datetime NOT NULL)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "series_episode_count"`);
    await queryRunner.query(`DROP INDEX "IDX_496422e8a1a64ce3af8cd33b7e"`);
    await queryRunner.query(`DROP INDEX "IDX_70e826c71cbd3eb5f0fb73080e"`);
    await queryRunner.query(`DROP INDEX "IDX_c4cccfd2f3262c8855d040bb85"`);
    await queryRunner.query(`DROP TABLE "watch_history"`);
  }
}
