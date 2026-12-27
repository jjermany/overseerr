import TheMovieDb from '@server/api/themoviedb';
import type { TmdbSearchMultiResponse } from '@server/api/themoviedb/interfaces';
import Media from '@server/entity/Media';
import { rankRelatedMatches } from '@server/lib/relatedSearch';
import { findSearchProvider } from '@server/lib/search';
import logger from '@server/logger';
import { mapSearchResults } from '@server/models/Search';
import { Router } from 'express';

const searchRoutes = Router();

searchRoutes.get('/', async (req, res, next) => {
  if (typeof req.query.query !== 'string' || !req.query.query.trim()) {
    return next({ status: 400, message: 'A search query is required.' });
  }

  const queryString = req.query.query;
  const searchProvider = findSearchProvider(queryString.toLowerCase());
  let results: TmdbSearchMultiResponse;

  try {
    if (searchProvider) {
      const [id] = queryString
        .toLowerCase()
        .match(searchProvider.pattern) as RegExpMatchArray;
      results = await searchProvider.search({
        id,
        language: (req.query.language as string) ?? req.locale,
        query: queryString,
      });
    } else {
      const tmdb = new TheMovieDb();

      results = await tmdb.searchMulti({
        query: queryString,
        page: Number(req.query.page),
        language: (req.query.language as string) ?? req.locale,
      });
    }

    const media = await Media.getRelatedMedia(
      results.results.map((result) => result.id)
    );

    return res.status(200).json({
      page: results.page,
      totalPages: results.total_pages,
      totalResults: results.total_results,
      results: mapSearchResults(results.results, media),
    });
  } catch (e) {
    logger.debug('Something went wrong retrieving search results', {
      label: 'API',
      errorMessage: e.message,
      query: req.query.query,
    });
    return next({
      status: 500,
      message: 'Unable to retrieve search results.',
    });
  }
});

/**
 * What a free-text search could mean as a theme: a matching genre and the
 * closest TMDB keywords, best match first. The search page uses these to show
 * "like ..." rows under the title matches.
 */
searchRoutes.get('/related', async (req, res, next) => {
  if (typeof req.query.query !== 'string' || !req.query.query.trim()) {
    return next({ status: 400, message: 'A search query is required.' });
  }

  const queryString = req.query.query;

  // ID lookups (tmdb:123, imdb:tt...) are not themes
  if (findSearchProvider(queryString.toLowerCase())) {
    return res.status(200).json({ results: [] });
  }

  const tmdb = new TheMovieDb();
  const language = (req.query.language as string) ?? req.locale;

  try {
    const [keywords, movieGenres, tvGenres] = await Promise.all([
      tmdb.searchKeyword({ query: queryString }),
      tmdb.getMovieGenres({ language }),
      tmdb.getTvGenres({ language }),
    ]);

    return res.status(200).json({
      results: rankRelatedMatches(
        queryString,
        keywords.results,
        movieGenres,
        tvGenres
      ),
    });
  } catch (e) {
    logger.debug('Something went wrong retrieving related search matches', {
      label: 'API',
      errorMessage: e.message,
      query: req.query.query,
    });
    return next({
      status: 500,
      message: 'Unable to retrieve related search matches.',
    });
  }
});

searchRoutes.get('/keyword', async (req, res, next) => {
  const tmdb = new TheMovieDb();

  try {
    const results = await tmdb.searchKeyword({
      query: req.query.query as string,
      page: Number(req.query.page),
    });

    return res.status(200).json(results);
  } catch (e) {
    logger.debug('Something went wrong retrieving keyword search results', {
      label: 'API',
      errorMessage: e.message,
      query: req.query.query,
    });
    return next({
      status: 500,
      message: 'Unable to retrieve keyword search results.',
    });
  }
});

searchRoutes.get('/company', async (req, res, next) => {
  const tmdb = new TheMovieDb();

  try {
    const results = await tmdb.searchCompany({
      query: req.query.query as string,
      page: Number(req.query.page),
    });

    return res.status(200).json(results);
  } catch (e) {
    logger.debug('Something went wrong retrieving company search results', {
      label: 'API',
      errorMessage: e.message,
      query: req.query.query,
    });
    return next({
      status: 500,
      message: 'Unable to retrieve company search results.',
    });
  }
});

export default searchRoutes;
