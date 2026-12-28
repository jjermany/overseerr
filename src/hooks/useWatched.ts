import { useUser } from '@app/hooks/useUser';
import type { UserWatchedResponse } from '@server/interfaces/api/mediaInterfaces';
import { useCallback, useMemo } from 'react';
import useSWR from 'swr';

export interface WatchedInfo {
  state: 'watched' | 'partial';
  /** Episodes watched, for a series in progress */
  watched?: number;
  /** Episodes aired so far; null while that is not known yet */
  aired?: number | null;
}

/**
 * What the signed-in user has watched, from the Tracearr history Overseerr
 * keeps. Every poster shares the one request, so this is safe to call from
 * each card.
 */
const useWatched = () => {
  const { user } = useUser();

  const { data } = useSWR<UserWatchedResponse>(
    user ? `/api/v1/user/${user.id}/watched` : null,
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      refreshInterval: 5 * 60000,
      shouldRetryOnError: false,
    }
  );

  const lookup = useMemo(
    () => ({
      movies: new Set(data?.movies ?? []),
      series: new Set(data?.series ?? []),
      seriesPartial: new Map(
        (data?.seriesPartial ?? []).map((item) => [item.tmdbId, item])
      ),
    }),
    [data]
  );

  const getWatched = useCallback(
    (tmdbId: number, mediaType: string): WatchedInfo | undefined => {
      if (mediaType === 'movie') {
        return lookup.movies.has(tmdbId) ? { state: 'watched' } : undefined;
      }

      if (mediaType === 'tv') {
        if (lookup.series.has(tmdbId)) {
          return { state: 'watched' };
        }

        const partial = lookup.seriesPartial.get(tmdbId);

        return partial
          ? { state: 'partial', watched: partial.watched, aired: partial.aired }
          : undefined;
      }

      return undefined;
    },
    [lookup]
  );

  return { getWatched };
};

/** Share of a series watched, as a bar width that is always visible */
export const watchedPercent = (info: WatchedInfo): number =>
  info.aired && info.watched !== undefined
    ? Math.min(96, Math.max(6, Math.round((info.watched / info.aired) * 100)))
    : 10;

export default useWatched;
