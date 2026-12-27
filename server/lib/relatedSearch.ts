export interface NamedId {
  id: number;
  name: string;
}

export interface RelatedKeywordMatch {
  type: 'keyword';
  id: number;
  name: string;
}

export interface RelatedGenreMatch {
  type: 'genre';
  name: string;
  movieGenreId?: number;
  tvGenreId?: number;
}

export type RelatedSearchMatch = RelatedKeywordMatch | RelatedGenreMatch;

export const MAX_RELATED_MATCHES = 5;

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Works out what a free-text search could mean as a theme: a genre whose name
 * is the query, and the TMDB keywords closest to it.
 *
 * Order: genre (exact name only), keywords equal to the query, keywords that
 * start with it, then the remaining keywords in the order TMDB returned them.
 */
export const rankRelatedMatches = (
  query: string,
  keywords: NamedId[],
  movieGenres: NamedId[],
  tvGenres: NamedId[],
  limit = MAX_RELATED_MATCHES
): RelatedSearchMatch[] => {
  const needle = normalize(query);

  if (!needle) {
    return [];
  }

  const matches: RelatedSearchMatch[] = [];

  const movieGenre = movieGenres.find((g) => normalize(g.name) === needle);
  const tvGenre = tvGenres.find((g) => normalize(g.name) === needle);

  if (movieGenre || tvGenre) {
    matches.push({
      type: 'genre',
      name: (movieGenre ?? tvGenre)?.name ?? query,
      movieGenreId: movieGenre?.id,
      tvGenreId: tvGenre?.id,
    });
  }

  const rank = (name: string): number => {
    const candidate = normalize(name);

    if (candidate === needle) {
      return 0;
    }

    return candidate.startsWith(needle) ? 1 : 2;
  };

  const seen = new Set<number>();

  keywords
    .filter((keyword) => {
      if (seen.has(keyword.id)) {
        return false;
      }

      seen.add(keyword.id);
      return true;
    })
    .map((keyword, index) => ({ keyword, index, rank: rank(keyword.name) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .forEach(({ keyword }) => {
      matches.push({ type: 'keyword', id: keyword.id, name: keyword.name });
    });

  return matches.slice(0, limit);
};
