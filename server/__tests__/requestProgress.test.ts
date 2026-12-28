import assert from 'node:assert/strict';

import { MediaType } from '@server/constants/media';
import type { DownloadingItem } from '@server/lib/downloadtracker';
import {
  buildMovieProgress,
  buildSeriesProgress,
} from '@server/lib/requestProgress';

type TestCase = {
  name: string;
  run: () => void;
};

const NOW = Date.parse('2026-12-27T12:00:00Z');
const DAY = 86400000;

const queueItem = (overrides: Partial<DownloadingItem>): DownloadingItem => ({
  mediaType: MediaType.TV,
  externalId: 1,
  size: 1000,
  sizeLeft: 380,
  status: 'downloading',
  trackedDownloadStatus: 'ok',
  trackedDownloadState: 'downloading',
  timeLeft: '00:04:00',
  estimatedCompletionTime: new Date(NOW + 240000),
  title: 'Some.Release.Name-GROUP',
  ...overrides,
});

const ep = (
  seasonNumber: number,
  episodeNumber: number,
  airedDaysAgo: number | null,
  hasFile: boolean
) => ({
  seasonNumber,
  episodeNumber,
  hasFile,
  monitored: true,
  airDateUtc:
    airedDaysAgo === null
      ? null
      : new Date(NOW - airedDaysAgo * DAY).toISOString(),
});

const queued = (
  seasonNumber: number,
  episodeNumber: number,
  overrides: Partial<DownloadingItem> = {}
) =>
  queueItem({
    episode: { seasonNumber, episodeNumber, absoluteEpisodeNumber: 0, id: 0 },
    ...overrides,
  });

const cases: TestCase[] = [
  {
    name: 'movie with nothing in the queue is still being searched for',
    run: () => {
      assert.deepEqual(buildMovieProgress({ available: false, queue: [] }), {
        stage: 'searching',
        percent: null,
        items: [],
      });
    },
  },
  {
    name: 'movie download reports percent and time, never the release name',
    run: () => {
      const result = buildMovieProgress({
        available: false,
        queue: [queueItem({ mediaType: MediaType.MOVIE })],
      });

      assert.equal(result.stage, 'downloading');
      assert.equal(result.percent, 62);
      assert.equal(
        result.estimatedCompletionTime,
        new Date(NOW + 240000).toISOString()
      );
      assert.equal(JSON.stringify(result).includes('GROUP'), false);
    },
  },
  {
    name: 'movie that is importing or stuck is labelled as such',
    run: () => {
      assert.equal(
        buildMovieProgress({
          available: false,
          queue: [queueItem({ trackedDownloadState: 'importPending' })],
        }).stage,
        'importing'
      );
      assert.equal(
        buildMovieProgress({
          available: false,
          queue: [queueItem({ trackedDownloadStatus: 'warning' })],
        }).stage,
        'stalled'
      );
      assert.equal(
        buildMovieProgress({ available: true, queue: [] }).stage,
        'available'
      );
    },
  },
  {
    name: 'series counts aired episodes only and lists what is outstanding',
    run: () => {
      const result = buildSeriesProgress({
        requestedSeasons: [2],
        now: NOW,
        episodes: [
          ep(1, 1, 400, false), // season not requested
          ep(0, 1, 50, false), // special
          ep(2, 1, 21, true),
          ep(2, 2, 14, true),
          ep(2, 3, 7, false),
          ep(2, 4, 1, false),
          ep(2, 5, -6, false),
          ep(2, 6, null, false),
        ],
        queue: [queued(2, 3)],
      });

      assert.equal(result.stage, 'downloading');
      assert.deepEqual(result.episodes, {
        aired: 4,
        ready: 2,
        downloading: 1,
        missing: 1,
        upcoming: 2,
      });
      // Two ready plus 62% of a third, out of four aired
      assert.equal(result.percent, 65.5);
      assert.deepEqual(
        result.items.map((i) => `${i.episodeNumber}:${i.state}`),
        ['3:downloading', '4:missing', '5:upcoming']
      );
      assert.equal(result.items[0].percent, 62);
      assert.equal(result.nextAirDate, new Date(NOW + 6 * DAY).toISOString());
    },
  },
  {
    name: 'percent keeps one decimal so large downloads visibly move',
    run: () => {
      const movie = buildMovieProgress({
        available: false,
        queue: [queueItem({ size: 40000, sizeLeft: 30050 })],
      });

      assert.equal(movie.percent, 24.9);

      const series = buildSeriesProgress({
        requestedSeasons: [1],
        now: NOW,
        episodes: [ep(1, 1, 14, false), ep(1, 2, 7, false), ep(1, 3, 1, false)],
        queue: [
          queued(1, 1, { trackedDownloadState: 'importing' }),
          queued(1, 2, { size: 1000, sizeLeft: 500 }),
        ],
      });

      // (1 importing + 0.5 downloading) of 3 aired, none in the library yet
      assert.equal(series.percent, 50);
      assert.equal(series.episodes?.ready, 0);
    },
  },
  {
    name: 'series that is caught up waits for the next episode',
    run: () => {
      const result = buildSeriesProgress({
        requestedSeasons: [2],
        now: NOW,
        episodes: [ep(2, 1, 14, true), ep(2, 2, 7, true), ep(2, 3, -7, false)],
        queue: [],
      });

      assert.equal(result.stage, 'waiting');
      assert.equal(result.percent, 100);
    },
  },
  {
    name: 'series stages: searching, importing, stalled, available',
    run: () => {
      const episodes = [ep(1, 1, 14, true), ep(1, 2, 7, false)];
      const stage = (queue: DownloadingItem[], eps = episodes) =>
        buildSeriesProgress({
          requestedSeasons: [1],
          episodes: eps,
          queue,
          now: NOW,
        }).stage;

      assert.equal(stage([]), 'searching');
      assert.equal(
        stage([queued(1, 2, { trackedDownloadState: 'importing' })]),
        'importing'
      );
      assert.equal(
        stage([queued(1, 2, { trackedDownloadStatus: 'error' })]),
        'stalled'
      );
      assert.equal(
        stage([], [ep(1, 1, 14, true), ep(1, 2, 7, true)]),
        'available'
      );
      assert.equal(stage([], []), 'searching');
    },
  },
];

let failed = false;

for (const testCase of cases) {
  try {
    testCase.run();
    process.stdout.write(`✓ ${testCase.name}\n`);
  } catch (error) {
    failed = true;
    process.stderr.write(`✗ ${testCase.name}\n`);
    process.stderr.write(
      `${
        error instanceof Error ? error.stack ?? error.message : String(error)
      }\n`
    );
  }
}

if (failed) {
  process.exitCode = 1;
}
