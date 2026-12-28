import type Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import type { PaginatedResponse } from './common';

export interface MediaResultsResponse extends PaginatedResponse {
  results: Media[];
}

/** TMDB IDs of what the signed-in user has watched */
export interface UserWatchedResponse {
  movies: number[];
  series: number[];
  /** Series the user has started, with episodes watched out of those aired */
  seriesPartial: { tmdbId: number; watched: number; aired: number | null }[];
}

export interface MediaWatchDataResponse {
  data?: {
    users: User[];
    playCount: number;
    playCount7Days: number;
    playCount30Days: number;
  };
  data4k?: {
    users: User[];
    playCount: number;
    playCount7Days: number;
    playCount30Days: number;
  };
}
