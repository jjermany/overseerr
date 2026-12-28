import { UserType, useUser } from '@app/hooks/useUser';
import type { UserWatchedResponse } from '@server/interfaces/api/mediaInterfaces';
import { useCallback, useMemo } from 'react';
import useSWR from 'swr';

export type WatchedState = 'watched' | 'partial';

/**
 * What the signed-in user has watched, from the Tracearr history Overseerr
 * keeps. Every poster shares the one request, so this is safe to call from
 * each card.
 */
const useWatched = () => {
  const { user } = useUser();

  const { data } = useSWR<UserWatchedResponse>(
    user?.userType === UserType.PLEX ? `/api/v1/user/${user.id}/watched` : null,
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
      seriesPartial: new Set(data?.seriesPartial ?? []),
    }),
    [data]
  );

  const getWatchedState = useCallback(
    (tmdbId: number, mediaType: string): WatchedState | undefined => {
      if (mediaType === 'movie') {
        return lookup.movies.has(tmdbId) ? 'watched' : undefined;
      }
      if (mediaType === 'tv') {
        return lookup.series.has(tmdbId)
          ? 'watched'
          : lookup.seriesPartial.has(tmdbId)
          ? 'partial'
          : undefined;
      }
      return undefined;
    },
    [lookup]
  );

  return { getWatchedState };
};

export default useWatched;
