import PlexAPI from '@server/api/plexapi';
import TheMovieDb from '@server/api/themoviedb';
import type { TracearrHistoryRecord } from '@server/api/tracearr';
import TracearrAPI, { TRACEARR_PAGE_SIZE } from '@server/api/tracearr';
import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import SeriesEpisodeCount from '@server/entity/SeriesEpisodeCount';
import { User } from '@server/entity/User';
import WatchHistory from '@server/entity/WatchHistory';
import type {
  MediaWatchDataResponse,
  UserWatchedResponse,
} from '@server/interfaces/api/mediaInterfaces';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { In, IsNull } from 'typeorm';

const DAY = 24 * 60 * 60 * 1000;
const MAX_PAGES = 5000;
const RECENTLY_WATCHED_LIMIT = 20;

export type SeriesWatchState = 'watched' | 'partial';

/** Plex ID embedded in an artwork path such as /library/metadata/87327/thumb/1 */
export const ratingKeyFromThumb = (thumbPath?: string | null): string | null =>
  thumbPath?.match(/\/library\/metadata\/(\d+)(?:\/|$)/)?.[1] ?? null;

export const normalizeTitle = (title: string): string =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Regular episodes that have aired so far. Specials (season 0) never count,
 * and neither do episodes of the current season that are still to come.
 */
export const countAiredEpisodes = (show: {
  seasons?: { season_number: number; episode_count: number }[];
  last_episode_to_air?: { season_number: number; episode_number: number };
}): number => {
  const last = show.last_episode_to_air;
  const seasons = (show.seasons ?? []).filter((s) => s.season_number > 0);

  if (!last || last.season_number < 1) {
    return 0;
  }

  return seasons.reduce((total, season) => {
    if (season.season_number < last.season_number) {
      return total + season.episode_count;
    }
    if (season.season_number === last.season_number) {
      // Some series number episodes continuously across seasons
      return total + Math.min(last.episode_number, season.episode_count);
    }
    return total;
  }, 0);
};

/**
 * A series counts as watched once every aired regular episode has been
 * seen. Until the aired count is known it stays "partial", never "watched".
 */
export const seriesWatchState = (
  watchedEpisodes: number,
  airedEpisodes?: number | null
): SeriesWatchState =>
  airedEpisodes && airedEpisodes > 0 && watchedEpisodes >= airedEpisodes
    ? 'watched'
    : 'partial';

export interface TitleIndex {
  /** `${normalized title}|${year}` -> Plex IDs */
  movies: Map<string, string[]>;
  /** normalized title -> Plex IDs */
  shows: Map<string, string[]>;
}

export type TitleMatch =
  | { result: 'matched'; ratingKey: string }
  | { result: 'ambiguous' | 'none' };

/**
 * Last-resort match on the Plex title. Movies need the year as well; an
 * episode's year is its own air year, so series go by title alone. Anything
 * that fits more than one library item is left alone rather than guessed.
 */
export const matchByTitle = (
  play: Pick<WatchHistory, 'mediaType' | 'title' | 'year'>,
  index: TitleIndex
): TitleMatch => {
  if (!play.title) {
    return { result: 'none' };
  }

  const title = normalizeTitle(play.title);
  const keys =
    play.mediaType === 'movie'
      ? index.movies.get(`${title}|${play.year ?? ''}`)
      : index.shows.get(title);

  if (!keys?.length) {
    return { result: 'none' };
  }

  return keys.length === 1
    ? { result: 'matched', ratingKey: keys[0] }
    : { result: 'ambiguous' };
};

export const toWatchHistory = (
  record: TracearrHistoryRecord
): WatchHistory | null => {
  const isEpisode = record.mediaType === 'episode';

  if ((!isEpisode && record.mediaType !== 'movie') || !record.user?.username) {
    return null;
  }

  return new WatchHistory({
    tracearrId: record.id,
    username: record.user.username.toLowerCase(),
    mediaType: record.mediaType,
    title: isEpisode ? record.showTitle : record.mediaTitle,
    year: record.year,
    seasonNumber: isEpisode ? record.seasonNumber : null,
    episodeNumber: isEpisode ? record.episodeNumber : null,
    ratingKey: ratingKeyFromThumb(record.thumbPath),
    watched: !!record.watched,
    startedAt: new Date(record.startedAt),
  });
};

interface MediaRef {
  id: number;
  mediaType: MediaType;
  is4k: boolean;
}

interface SyncReport {
  fetched: number;
  added: number;
  matched: number;
  unmatched: number;
  ambiguous: number;
}

const isConfigured = (): boolean => {
  const settings = getSettings().tracearr;
  return !!settings.hostname && !!settings.port && !!settings.apiKey;
};

class TracearrSync {
  private isRunning = false;
  private lastUnmatchedRetry = 0;
  private lastFullFetch = 0;

  public running(): boolean {
    return this.isRunning;
  }

  public async run(): Promise<void> {
    if (this.isRunning || !isConfigured()) {
      return;
    }

    this.isRunning = true;

    try {
      const report: SyncReport = {
        fetched: 0,
        added: 0,
        matched: 0,
        unmatched: 0,
        ambiguous: 0,
      };

      const newIds = await this.fetchPlays(report);
      await this.matchPlays(newIds, report);
      await this.refreshEpisodeCounts();

      logger.info('Tracearr sync complete', {
        label: 'Tracearr Sync',
        ...report,
      });
    } catch (e) {
      logger.error('Tracearr sync failed', {
        label: 'Tracearr Sync',
        errorMessage: e.message,
      });
    } finally {
      this.isRunning = false;
    }
  }

  /** Copies new plays into the local table; returns the row IDs added */
  private async fetchPlays(report: SyncReport): Promise<number[]> {
    const repository = getRepository(WatchHistory);
    const tracearr = new TracearrAPI(getSettings().tracearr);

    // Everything is fetched once a day, and until a full pass has finished.
    // Tracearr lists newest plays first, so an interrupted first run would
    // otherwise leave older history behind for good, and plays imported into
    // Tracearr later would never arrive.
    const fullFetch = Date.now() - this.lastFullFetch > DAY;

    const latest = fullFetch
      ? null
      : await repository.findOne({
          where: {},
          order: { startedAt: 'DESC' },
        });

    // A day of overlap covers time zone differences and plays that were
    // still in progress during the previous run.
    const startDate = latest
      ? new Date(latest.startedAt.getTime() - DAY).toISOString().slice(0, 10)
      : undefined;

    const newIds: number[] = [];

    for (let page = 1; page <= MAX_PAGES; page++) {
      const response = await tracearr.getHistory({ page, startDate });
      const plays = response.data
        .map(toWatchHistory)
        .filter((play): play is WatchHistory => !!play);

      report.fetched += response.data.length;

      if (plays.length) {
        const existing = await repository.find({
          where: { tracearrId: In(plays.map((play) => play.tracearrId)) },
        });
        const existingById = new Map(
          existing.map((row) => [row.tracearrId, row])
        );

        for (const play of plays) {
          const row = existingById.get(play.tracearrId);

          if (!row) {
            const saved = await repository.save(play);
            existingById.set(saved.tracearrId, saved);
            newIds.push(saved.id);
            report.added++;
          } else if (row.watched !== play.watched) {
            row.watched = play.watched;
            await repository.save(row);
          }
        }
      }

      if (
        !response.data.length ||
        page * TRACEARR_PAGE_SIZE >= response.meta.total
      ) {
        break;
      }
    }

    if (fullFetch) {
      this.lastFullFetch = Date.now();
    }

    return newIds;
  }

  private async matchPlays(newIds: number[], report: SyncReport) {
    const repository = getRepository(WatchHistory);
    const retryOld = Date.now() - this.lastUnmatchedRetry > DAY;

    if (retryOld) {
      // A title cleared from Overseerr and scanned again gets a new row, so
      // plays pointing at the old one go back to unmatched and are retried.
      await repository.query(
        `UPDATE "watch_history" SET "mediaId" = NULL WHERE "mediaId" IS NOT NULL AND "mediaId" NOT IN (SELECT "id" FROM "media")`
      );
    }

    const plays = retryOld
      ? await repository.find({ where: { mediaId: IsNull() } })
      : newIds.length
      ? await repository.find({ where: { id: In(newIds), mediaId: IsNull() } })
      : [];

    if (!plays.length) {
      return;
    }

    if (retryOld) {
      this.lastUnmatchedRetry = Date.now();
    }

    const mediaByKey = new Map<string, MediaRef>();
    const allMedia = await getRepository(Media)
      .createQueryBuilder('media')
      .select([
        'media.id',
        'media.mediaType',
        'media.ratingKey',
        'media.ratingKey4k',
      ])
      .where('media.ratingKey IS NOT NULL OR media.ratingKey4k IS NOT NULL')
      .getMany();

    for (const media of allMedia) {
      if (media.ratingKey) {
        mediaByKey.set(media.ratingKey, {
          id: media.id,
          mediaType: media.mediaType,
          is4k: false,
        });
      }
      if (media.ratingKey4k && !mediaByKey.has(media.ratingKey4k)) {
        mediaByKey.set(media.ratingKey4k, {
          id: media.id,
          mediaType: media.mediaType,
          is4k: true,
        });
      }
    }

    const lookup = (play: WatchHistory, key?: string | null) => {
      const media = key ? mediaByKey.get(key) : undefined;
      const wanted =
        play.mediaType === 'movie' ? MediaType.MOVIE : MediaType.TV;
      return media && media.mediaType === wanted ? media : undefined;
    };

    let plexClient: PlexAPI | null | undefined;
    const getPlex = async () => {
      if (plexClient === undefined) {
        const admin = await getRepository(User).findOne({
          select: { id: true, plexToken: true },
          where: { id: 1 },
        });
        plexClient = admin?.plexToken
          ? new PlexAPI({ plexToken: admin.plexToken })
          : null;
      }
      return plexClient;
    };

    // The artwork can belong to a season or an episode; Plex knows which
    // series it sits under.
    const parentKeys = new Map<string, string | null>();
    const resolveParent = async (key: string): Promise<string | null> => {
      if (!parentKeys.has(key)) {
        let parent: string | null = null;
        try {
          const metadata = await (await getPlex())?.getMetadata(key);
          parent =
            metadata?.grandparentRatingKey ?? metadata?.parentRatingKey ?? null;
        } catch {
          // The item no longer exists in Plex under this ID
        }
        parentKeys.set(key, parent);
      }
      return parentKeys.get(key) ?? null;
    };

    let titleIndex: TitleIndex | undefined;
    const getTitleIndex = async () => {
      titleIndex ??= await this.buildTitleIndex(await getPlex());
      return titleIndex;
    };

    const skipped = new Map<string, number>();

    for (const play of plays) {
      let media = lookup(play, play.ratingKey);

      if (!media && play.ratingKey) {
        media = lookup(play, await resolveParent(play.ratingKey));
      }

      if (!media) {
        const byTitle = matchByTitle(play, await getTitleIndex());

        if (byTitle.result === 'matched') {
          media = lookup(play, byTitle.ratingKey);
        } else if (byTitle.result === 'ambiguous') {
          report.ambiguous++;
        }
      }

      if (media) {
        play.mediaId = media.id;
        play.is4k = media.is4k;
        await repository.save(play);
        report.matched++;
      } else {
        report.unmatched++;
        const label = `${play.title ?? 'Unknown'}${
          play.mediaType === 'movie' && play.year ? ` (${play.year})` : ''
        }`;
        skipped.set(label, (skipped.get(label) ?? 0) + 1);
      }
    }

    if (skipped.size) {
      logger.info('Plays that could not be tied to a title in Overseerr', {
        label: 'Tracearr Sync',
        titles: [...skipped.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 50)
          .map(([title, plays]) => `${title}: ${plays}`),
        distinctTitles: skipped.size,
      });
    }
  }

  private async buildTitleIndex(plex: PlexAPI | null): Promise<TitleIndex> {
    const index: TitleIndex = { movies: new Map(), shows: new Map() };

    if (!plex) {
      return index;
    }

    const add = (map: Map<string, string[]>, key: string, value: string) => {
      const keys = map.get(key) ?? [];
      if (!keys.includes(value)) {
        keys.push(value);
      }
      map.set(key, keys);
    };

    const size = 500;

    for (const library of getSettings().plex.libraries) {
      if (!library.enabled) {
        continue;
      }

      try {
        for (let offset = 0; ; offset += size) {
          const { items, totalSize } = await plex.getLibraryContents(
            library.id,
            { offset, size }
          );

          for (const item of items) {
            if (item.type === 'movie') {
              add(
                index.movies,
                `${normalizeTitle(item.title)}|${item.year ?? ''}`,
                item.ratingKey
              );
            } else if (item.type === 'show') {
              add(index.shows, normalizeTitle(item.title), item.ratingKey);
            }
          }

          if (!items.length || offset + size >= totalSize) {
            break;
          }
        }
      } catch (e) {
        logger.warn('Could not read a Plex library for title matching', {
          label: 'Tracearr Sync',
          library: library.name,
          errorMessage: e.message,
        });
      }
    }

    return index;
  }

  /** Keeps the aired-episode count fresh for every series with plays */
  private async refreshEpisodeCounts() {
    const rows: { tmdbId: number }[] = await getRepository(Media)
      .createQueryBuilder('media')
      .select('media.tmdbId', 'tmdbId')
      .where('media.mediaType = :type', { type: MediaType.TV })
      .andWhere(
        `media.id IN (SELECT DISTINCT "mediaId" FROM "watch_history" WHERE "mediaType" = 'episode' AND "mediaId" IS NOT NULL)`
      )
      .getRawMany();

    if (!rows.length) {
      return;
    }

    const repository = getRepository(SeriesEpisodeCount);
    const known = new Map(
      (await repository.find()).map((row) => [row.tmdbId, row])
    );
    const tmdb = new TheMovieDb();

    for (const { tmdbId } of rows) {
      const current = known.get(tmdbId);

      if (current && Date.now() - current.checkedAt.getTime() < DAY) {
        continue;
      }

      try {
        const show = await tmdb.getTvShow({ tvId: tmdbId });
        await repository.save(
          new SeriesEpisodeCount({
            tmdbId,
            airedEpisodes: countAiredEpisodes(show),
            checkedAt: new Date(),
          })
        );
      } catch (e) {
        logger.debug('Could not refresh the aired episode count', {
          label: 'Tracearr Sync',
          tmdbId,
          errorMessage: e.message,
        });
      }
    }
  }
}

const usernameOf = (user: Pick<User, 'plexUsername'>): string | null =>
  user.plexUsername ? user.plexUsername.toLowerCase() : null;

const playWindow = async (mediaId: number, is4k: boolean) => {
  const repository = getRepository(WatchHistory);
  const since = (days: number) => new Date(Date.now() - days * DAY);

  const base = () =>
    repository
      .createQueryBuilder('play')
      .where('play.mediaId = :mediaId', { mediaId })
      .andWhere('play.is4k = :is4k', { is4k });

  const [playCount, playCount7Days, playCount30Days, usernames] =
    await Promise.all([
      base().getCount(),
      base()
        .andWhere('play.startedAt >= :since', { since: since(7) })
        .getCount(),
      base()
        .andWhere('play.startedAt >= :since', { since: since(30) })
        .getCount(),
      base()
        .select('DISTINCT play.username', 'username')
        .getRawMany<{ username: string }>(),
    ]);

  const users = usernames.length
    ? await getRepository(User)
        .createQueryBuilder('user')
        .where('LOWER(user.plexUsername) IN (:...usernames)', {
          usernames: usernames.map((row) => row.username),
        })
        .getMany()
    : [];

  return { users, playCount, playCount7Days, playCount30Days };
};

/** Play counts and viewers for one title, for the admin Manage panel */
export const getMediaWatchData = async (
  media: Media
): Promise<MediaWatchDataResponse> => {
  const response: MediaWatchDataResponse = {};

  if (media.ratingKey) {
    response.data = await playWindow(media.id, false);
  }

  if (media.ratingKey4k) {
    response.data4k = await playWindow(media.id, true);
  }

  return response;
};

/** The titles a user played most recently, newest first */
export const getUserWatchData = async (
  user: Pick<User, 'plexUsername'>
): Promise<{ recentlyWatched: Media[]; playCount: number }> => {
  const username = usernameOf(user);

  if (!username) {
    return { recentlyWatched: [], playCount: 0 };
  }

  const repository = getRepository(WatchHistory);

  const playCount = await repository.count({ where: { username } });
  const recent = await repository
    .createQueryBuilder('play')
    .select('play.mediaId', 'mediaId')
    .addSelect('MAX(play.startedAt)', 'lastPlayed')
    .where('play.username = :username', { username })
    .andWhere('play.mediaId IS NOT NULL')
    .groupBy('play.mediaId')
    .orderBy('lastPlayed', 'DESC')
    .limit(RECENTLY_WATCHED_LIMIT)
    .getRawMany<{ mediaId: number }>();

  const ids = recent.map((row) => Number(row.mediaId));
  const media = ids.length
    ? await getRepository(Media).find({ where: { id: In(ids) } })
    : [];

  return {
    recentlyWatched: ids
      .map((id) => media.find((item) => item.id === id))
      .filter((item): item is Media => !!item),
    playCount,
  };
};

/** What a user has watched, as TMDB IDs, for the marks on posters */
export const getUserWatched = async (
  user: Pick<User, 'plexUsername'>
): Promise<UserWatchedResponse> => {
  const response: UserWatchedResponse = {
    movies: [],
    series: [],
    seriesPartial: [],
  };
  const username = usernameOf(user);

  if (!username) {
    return response;
  }

  const rows = await getRepository(WatchHistory)
    .createQueryBuilder('play')
    .innerJoin(Media, 'media', 'media.id = play.mediaId')
    .leftJoin(SeriesEpisodeCount, 'count', 'count.tmdbId = media.tmdbId')
    .select('media.tmdbId', 'tmdbId')
    .addSelect('play.mediaType', 'mediaType')
    .addSelect('MAX(count.airedEpisodes)', 'airedEpisodes')
    .addSelect(
      `COUNT(DISTINCT CASE WHEN play.seasonNumber > 0 THEN play.seasonNumber || '-' || play.episodeNumber END)`,
      'episodes'
    )
    .where('play.username = :username', { username })
    .andWhere('play.watched = :watched', { watched: true })
    .groupBy('media.tmdbId')
    .addGroupBy('play.mediaType')
    .getRawMany<{
      tmdbId: number;
      mediaType: string;
      airedEpisodes: number | null;
      episodes: number;
    }>();

  for (const row of rows) {
    if (row.mediaType === 'movie') {
      response.movies.push(Number(row.tmdbId));
    } else if (
      seriesWatchState(Number(row.episodes), row.airedEpisodes) === 'watched'
    ) {
      response.series.push(Number(row.tmdbId));
    } else {
      response.seriesPartial.push({
        tmdbId: Number(row.tmdbId),
        watched: Number(row.episodes),
        aired: row.airedEpisodes ? Number(row.airedEpisodes) : null,
      });
    }
  }

  return response;
};

export const tracearrConfigured = isConfigured;

const tracearrSync = new TracearrSync();

export default tracearrSync;
