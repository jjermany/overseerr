import { ANIME_KEYWORD_ID } from '@server/api/themoviedb/constants';

const ANIME_KEYWORD_NAME = 'anime';

export const hasAnimeKeyword = (keywords: unknown): boolean => {
  if (!Array.isArray(keywords)) {
    return false;
  }

  return keywords.some((keyword) => {
    if (typeof keyword === 'string') {
      return keyword.trim().toLowerCase() === ANIME_KEYWORD_NAME;
    }

    if (keyword && typeof keyword === 'object') {
      const candidate = keyword as { id?: number; name?: string };

      if (candidate.id === ANIME_KEYWORD_ID) {
        return true;
      }

      if (
        typeof candidate.name === 'string' &&
        candidate.name.trim().toLowerCase() === ANIME_KEYWORD_NAME
      ) {
        return true;
      }
    }

    return false;
  });
};

export default hasAnimeKeyword;
