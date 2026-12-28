import assert from 'node:assert/strict';

import type { TracearrHistoryRecord } from '@server/api/tracearr';
import type { TitleIndex } from '@server/lib/watchHistory';
import {
  countAiredEpisodes,
  matchByTitle,
  normalizeTitle,
  ratingKeyFromThumb,
  seriesWatchState,
  toWatchHistory,
} from '@server/lib/watchHistory';

type TestCase = {
  name: string;
  run: () => void;
};

const record = (
  overrides: Partial<TracearrHistoryRecord>
): TracearrHistoryRecord => ({
  id: 'play-1',
  serverId: 'server-1',
  state: 'stopped',
  mediaType: 'episode',
  mediaTitle: 'Behind the Music',
  showTitle: 'High Potential',
  seasonNumber: 2,
  episodeNumber: 4,
  year: 2025,
  thumbPath: '/library/metadata/87327/thumb/1796554015',
  startedAt: '2026-12-27T20:21:55.690Z',
  stoppedAt: '2026-12-27T21:05:52.014Z',
  watched: true,
  user: { id: 'user-1', username: 'CodySo5' },
  ...overrides,
});

const index: TitleIndex = {
  movies: new Map([
    ['dune|2021', ['100']],
    ['dune|1984', ['101']],
    ['the thing|1982', ['102', '103']],
  ]),
  shows: new Map([
    ['high potential', ['200']],
    ['the office', ['201', '202']],
  ]),
};

const tests: TestCase[] = [
  {
    name: 'reads the Plex ID out of an artwork path',
    run: () => {
      assert.equal(
        ratingKeyFromThumb('/library/metadata/87327/thumb/1796554015'),
        '87327'
      );
      assert.equal(ratingKeyFromThumb('/library/metadata/42'), '42');
      assert.equal(ratingKeyFromThumb('https://example.test/poster.jpg'), null);
      assert.equal(ratingKeyFromThumb(null), null);
    },
  },
  {
    name: 'normalizes titles so punctuation and accents do not matter',
    run: () => {
      assert.equal(normalizeTitle('Amélie'), 'amelie');
      assert.equal(normalizeTitle('Law & Order: SVU'), 'law and order svu');
      assert.equal(normalizeTitle("  Schitt's Creek "), 'schitt s creek');
    },
  },
  {
    name: 'turns an episode play into a row filed under the series',
    run: () => {
      const play = toWatchHistory(record({}));

      assert.ok(play);
      assert.equal(play.username, 'codyso5');
      assert.equal(play.title, 'High Potential');
      assert.equal(play.seasonNumber, 2);
      assert.equal(play.episodeNumber, 4);
      assert.equal(play.ratingKey, '87327');
      assert.equal(play.watched, true);
    },
  },
  {
    name: 'turns a movie play into a row without episode numbers',
    run: () => {
      const play = toWatchHistory(
        record({
          mediaType: 'movie',
          mediaTitle: 'Dune',
          showTitle: null,
          year: 2021,
        })
      );

      assert.ok(play);
      assert.equal(play.title, 'Dune');
      assert.equal(play.seasonNumber, null);
      assert.equal(play.episodeNumber, null);
    },
  },
  {
    name: 'ignores music, live TV and plays without a user',
    run: () => {
      assert.equal(toWatchHistory(record({ mediaType: 'track' })), null);
      assert.equal(toWatchHistory(record({ mediaType: 'live' })), null);
      assert.equal(toWatchHistory(record({ user: null })), null);
    },
  },
  {
    name: 'matches a movie by title only together with its year',
    run: () => {
      assert.deepEqual(
        matchByTitle({ mediaType: 'movie', title: 'Dune', year: 1984 }, index),
        { result: 'matched', ratingKey: '101' }
      );
      assert.deepEqual(
        matchByTitle({ mediaType: 'movie', title: 'Dune', year: 2000 }, index),
        { result: 'none' }
      );
      assert.deepEqual(
        matchByTitle({ mediaType: 'movie', title: 'Dune', year: null }, index),
        { result: 'none' }
      );
    },
  },
  {
    name: 'matches a series by title and ignores the episode year',
    run: () => {
      assert.deepEqual(
        matchByTitle(
          { mediaType: 'episode', title: 'High Potential', year: 2025 },
          index
        ),
        { result: 'matched', ratingKey: '200' }
      );
    },
  },
  {
    name: 'refuses to guess when a title fits two library items',
    run: () => {
      assert.deepEqual(
        matchByTitle(
          { mediaType: 'movie', title: 'The Thing', year: 1982 },
          index
        ),
        { result: 'ambiguous' }
      );
      assert.deepEqual(
        matchByTitle(
          { mediaType: 'episode', title: 'The Office', year: 2005 },
          index
        ),
        { result: 'ambiguous' }
      );
    },
  },
  {
    name: 'counts aired episodes without specials or episodes still to come',
    run: () => {
      assert.equal(
        countAiredEpisodes({
          seasons: [
            { season_number: 0, episode_count: 5 },
            { season_number: 1, episode_count: 13 },
            { season_number: 2, episode_count: 18 },
          ],
          last_episode_to_air: { season_number: 2, episode_number: 4 },
        }),
        17
      );
    },
  },
  {
    name: 'handles series that number episodes continuously',
    run: () => {
      assert.equal(
        countAiredEpisodes({
          seasons: [
            { season_number: 1, episode_count: 12 },
            { season_number: 2, episode_count: 12 },
          ],
          last_episode_to_air: { season_number: 2, episode_number: 24 },
        }),
        24
      );
    },
  },
  {
    name: 'counts nothing for a series that has not aired',
    run: () => {
      assert.equal(
        countAiredEpisodes({
          seasons: [{ season_number: 1, episode_count: 8 }],
        }),
        0
      );
    },
  },
  {
    name: 'marks a series watched only once every aired episode is seen',
    run: () => {
      assert.equal(seriesWatchState(17, 17), 'watched');
      assert.equal(seriesWatchState(18, 17), 'watched');
      assert.equal(seriesWatchState(16, 17), 'partial');
    },
  },
  {
    name: 'keeps a series partial while the aired count is unknown',
    run: () => {
      assert.equal(seriesWatchState(5, null), 'partial');
      assert.equal(seriesWatchState(5, undefined), 'partial');
      assert.equal(seriesWatchState(5, 0), 'partial');
    },
  },
];

let failed = 0;

for (const test of tests) {
  try {
    test.run();
    console.log(`ok - ${test.name}`);
  } catch (e) {
    failed++;
    console.error(`not ok - ${test.name}`);
    console.error(e);
  }
}

if (failed > 0) {
  process.exit(1);
}

console.log(`${tests.length} tests passed`);
