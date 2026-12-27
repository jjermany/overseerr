import assert from 'node:assert/strict';

import { rankRelatedMatches } from '@server/lib/relatedSearch';

type TestCase = {
  name: string;
  run: () => void;
};

const keywords = [
  { id: 1, name: 'crime' },
  { id: 2, name: 'true crime documentary' },
  { id: 3, name: 'True Crime' },
  { id: 4, name: 'based on true crime' },
];

const movieGenres = [
  { id: 27, name: 'Horror' },
  { id: 80, name: 'Crime' },
];

const tvGenres = [
  { id: 80, name: 'Crime' },
  { id: 10765, name: 'Sci-Fi & Fantasy' },
];

const cases: TestCase[] = [
  {
    name: 'exact keyword comes first, then prefix matches, then the rest in TMDB order',
    run: () => {
      const result = rankRelatedMatches(
        'true crime',
        keywords,
        movieGenres,
        tvGenres
      );

      assert.deepEqual(
        result.map((match) => match.name),
        ['True Crime', 'true crime documentary', 'crime', 'based on true crime']
      );
    },
  },
  {
    name: 'a genre named by the query leads, ahead of the keyword of the same name',
    run: () => {
      const result = rankRelatedMatches(
        ' CRIME ',
        keywords,
        movieGenres,
        tvGenres
      );

      assert.deepEqual(result[0], {
        type: 'genre',
        name: 'Crime',
        movieGenreId: 80,
        tvGenreId: 80,
      });
      assert.deepEqual(result[1], { type: 'keyword', id: 1, name: 'crime' });
    },
  },
  {
    name: 'a genre that exists only for movies has no tv id',
    run: () => {
      const [genre] = rankRelatedMatches('horror', [], movieGenres, tvGenres);

      assert.deepEqual(genre, {
        type: 'genre',
        name: 'Horror',
        movieGenreId: 27,
        tvGenreId: undefined,
      });
    },
  },
  {
    name: 'nothing matches gives an empty list',
    run: () => {
      assert.deepEqual(
        rankRelatedMatches('zzzz', [], movieGenres, tvGenres),
        []
      );
      assert.deepEqual(
        rankRelatedMatches('   ', keywords, movieGenres, tvGenres),
        []
      );
    },
  },
  {
    name: 'results are capped and duplicate keyword ids are dropped',
    run: () => {
      const many = Array.from({ length: 12 }, (_, i) => ({
        id: i < 2 ? 100 : 100 + i,
        name: `heist ${i}`,
      }));
      const result = rankRelatedMatches('heist', many, [], []);

      assert.equal(result.length, 5);
      assert.equal(
        new Set(result.map((m) => (m.type === 'keyword' ? m.id : -1))).size,
        5
      );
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
