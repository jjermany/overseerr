import SonarrAPI from '@server/api/servarr/sonarr';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { DownloadingItem } from '@server/lib/downloadtracker';
import { getSettings } from '@server/lib/settings';
import { getEpisodeAirDate } from '@server/subscriber/sonarrEpisodeDate';

export type ProgressStage =
  | 'pending'
  | 'searching'
  | 'downloading'
  | 'importing'
  | 'stalled'
  | 'waiting'
  | 'available';

export type EpisodeState =
  | 'ready'
  | 'downloading'
  | 'importing'
  | 'stalled'
  | 'missing'
  | 'upcoming';

export interface EpisodeProgress {
  seasonNumber: number;
  episodeNumber: number;
  state: EpisodeState;
  percent?: number;
  estimatedCompletionTime?: string;
  airDate?: string;
}

export interface RequestProgress {
  stage: ProgressStage;
  /** 0-100, or null when there is nothing to measure yet */
  percent: number | null;
  estimatedCompletionTime?: string;
  episodes?: {
    aired: number;
    ready: number;
    downloading: number;
    missing: number;
    upcoming: number;
  };
  /** Episodes that are not in the library yet, soonest first */
  items: EpisodeProgress[];
  nextAirDate?: string;
}

export interface ProgressEpisode {
  seasonNumber: number;
  episodeNumber: number;
  hasFile: boolean;
  monitored: boolean;
  airDate?: string | null;
  airDateUtc?: string | null;
}

const MAX_UPCOMING_ITEMS = 3;

type ActiveState = 'downloading' | 'importing' | 'stalled';

const queueItemState = (item: DownloadingItem): ActiveState => {
  const trackedStatus = (item.trackedDownloadStatus ?? '').toLowerCase();
  const trackedState = (item.trackedDownloadState ?? '').toLowerCase();
  const status = (item.status ?? '').toLowerCase();

  if (
    trackedState === 'importpending' ||
    trackedState === 'importing' ||
    trackedState === 'imported'
  ) {
    return 'importing';
  }

  if (
    trackedStatus === 'warning' ||
    trackedStatus === 'error' ||
    status === 'warning' ||
    status === 'failed'
  ) {
    return 'stalled';
  }

  return 'downloading';
};

const queueItemPercent = (item: DownloadingItem): number =>
  item.size > 0
    ? Math.min(
        100,
        Math.max(0, Math.round(((item.size - item.sizeLeft) / item.size) * 100))
      )
    : 0;

const isoDate = (value?: Date | string | number | null): string | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

export const pendingProgress = (): RequestProgress => ({
  stage: 'pending',
  percent: null,
  items: [],
});

/**
 * A movie is one download: either it is in the library, in the queue, or the
 * download service is still looking for it.
 */
export const buildMovieProgress = ({
  available,
  queue,
}: {
  available: boolean;
  queue: DownloadingItem[];
}): RequestProgress => {
  if (available) {
    return { stage: 'available', percent: 100, items: [] };
  }

  if (queue.length === 0) {
    return { stage: 'searching', percent: null, items: [] };
  }

  // Prefer the item that is furthest along if a movie is queued twice
  const item = [...queue].sort(
    (a, b) => queueItemPercent(b) - queueItemPercent(a)
  )[0];
  const state = queueItemState(item);

  return {
    stage: state,
    percent: state === 'importing' ? 100 : queueItemPercent(item),
    estimatedCompletionTime:
      state === 'downloading'
        ? isoDate(item.estimatedCompletionTime)
        : undefined,
    items: [],
  };
};

/**
 * A series request is measured against the episodes that have aired so far in
 * the requested seasons. Specials never count.
 */
export const buildSeriesProgress = ({
  requestedSeasons,
  episodes,
  queue,
  now = Date.now(),
}: {
  requestedSeasons: number[];
  episodes: ProgressEpisode[];
  queue: DownloadingItem[];
  now?: number;
}): RequestProgress => {
  const seasons = new Set(requestedSeasons.filter((season) => season !== 0));

  const relevant = episodes
    .filter(
      (episode) =>
        seasons.has(episode.seasonNumber) &&
        (episode.monitored || episode.hasFile)
    )
    .sort(
      (a, b) =>
        a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber
    );

  const counts = {
    aired: 0,
    ready: 0,
    downloading: 0,
    missing: 0,
    upcoming: 0,
  };
  const active: EpisodeProgress[] = [];
  const missing: EpisodeProgress[] = [];
  const upcoming: EpisodeProgress[] = [];

  for (const episode of relevant) {
    const base = {
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
    };

    if (episode.hasFile) {
      counts.ready += 1;
      counts.aired += 1;
      continue;
    }

    const queued = queue.find(
      (item) =>
        item.episode?.seasonNumber === episode.seasonNumber &&
        item.episode?.episodeNumber === episode.episodeNumber
    );
    const airDate = getEpisodeAirDate(episode);

    if (queued) {
      const state = queueItemState(queued);

      counts.downloading += 1;
      counts.aired += 1;
      active.push({
        ...base,
        state,
        percent: state === 'importing' ? 100 : queueItemPercent(queued),
        estimatedCompletionTime:
          state === 'downloading'
            ? isoDate(queued.estimatedCompletionTime)
            : undefined,
      });
    } else if (airDate !== undefined && airDate <= now) {
      counts.missing += 1;
      counts.aired += 1;
      missing.push({ ...base, state: 'missing', airDate: isoDate(airDate) });
    } else {
      counts.upcoming += 1;
      upcoming.push({ ...base, state: 'upcoming', airDate: isoDate(airDate) });
    }
  }

  const datedUpcoming = upcoming
    .filter((episode) => episode.airDate)
    .sort((a, b) => (a.airDate as string).localeCompare(b.airDate as string));
  const nextAirDate = datedUpcoming[0]?.airDate;

  let stage: ProgressStage;

  if (active.some((episode) => episode.state === 'downloading')) {
    stage = 'downloading';
  } else if (active.some((episode) => episode.state === 'importing')) {
    stage = 'importing';
  } else if (active.some((episode) => episode.state === 'stalled')) {
    stage = 'stalled';
  } else if (counts.missing > 0 || relevant.length === 0) {
    stage = 'searching';
  } else if (counts.upcoming > 0) {
    stage = 'waiting';
  } else {
    stage = 'available';
  }

  return {
    stage,
    percent:
      counts.aired > 0 ? Math.round((counts.ready / counts.aired) * 100) : null,
    episodes: counts,
    items: [
      ...active,
      ...missing,
      ...(datedUpcoming.length > 0 ? datedUpcoming : upcoming).slice(
        0,
        MAX_UPCOMING_ITEMS
      ),
    ],
    nextAirDate,
  };
};

const EPISODE_CACHE_MS = 60 * 1000;
const episodeCache = new Map<
  string,
  { fetchedAt: number; episodes: Promise<ProgressEpisode[]> }
>();

/**
 * Episode lists are fetched from Sonarr at most once a minute per series, no
 * matter how many people have the request open.
 */
const getSeriesEpisodes = (
  serverId: number,
  seriesId: number
): Promise<ProgressEpisode[]> => {
  const key = `${serverId}-${seriesId}`;
  const cached = episodeCache.get(key);

  if (cached && Date.now() - cached.fetchedAt < EPISODE_CACHE_MS) {
    return cached.episodes;
  }

  const sonarrSettings = getSettings().sonarr.find(
    (sonarr) => sonarr.id === serverId
  );

  if (!sonarrSettings) {
    return Promise.resolve([]);
  }

  const sonarr = new SonarrAPI({
    apiKey: sonarrSettings.apiKey,
    url: SonarrAPI.buildUrl(sonarrSettings, '/api/v3'),
  });

  const episodes = sonarr.getEpisodesBySeriesId(seriesId);

  episodeCache.set(key, { fetchedAt: Date.now(), episodes });
  // A failed fetch must not be served from the cache for the next minute
  episodes.catch(() => episodeCache.delete(key));

  return episodes;
};

/**
 * Where a request stands right now. Returns null for requests that are not
 * being worked on (declined, failed, completed).
 */
export const getRequestProgress = async (
  request: MediaRequest
): Promise<RequestProgress | null> => {
  if (request.status === MediaRequestStatus.PENDING) {
    return pendingProgress();
  }

  if (request.status !== MediaRequestStatus.APPROVED) {
    return null;
  }

  const media = request.media;
  const is4k = request.is4k;
  const queue = (is4k ? media.downloadStatus4k : media.downloadStatus) ?? [];
  const available =
    media[is4k ? 'status4k' : 'status'] === MediaStatus.AVAILABLE;

  if (request.type === MediaType.MOVIE) {
    return buildMovieProgress({ available, queue });
  }

  const serverId = media[is4k ? 'serviceId4k' : 'serviceId'];
  const seriesId = media[is4k ? 'externalServiceId4k' : 'externalServiceId'];

  if (
    serverId === null ||
    serverId === undefined ||
    seriesId === null ||
    seriesId === undefined
  ) {
    // Not handed to Sonarr yet, or Sonarr has not been scanned since
    return available
      ? { stage: 'available', percent: 100, items: [] }
      : { stage: 'searching', percent: null, items: [] };
  }

  const episodes = await getSeriesEpisodes(serverId, seriesId);

  return buildSeriesProgress({
    requestedSeasons: request.seasons.map((season) => season.seasonNumber),
    episodes,
    queue,
  });
};
