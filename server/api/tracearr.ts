import type { TracearrSettings } from '@server/lib/settings';
import logger from '@server/logger';
import type { AxiosInstance } from 'axios';
import axios from 'axios';

export interface TracearrHistoryRecord {
  id: string;
  serverId: string;
  state: string;
  mediaType: string;
  mediaTitle: string | null;
  showTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  year: number | null;
  thumbPath: string | null;
  startedAt: string;
  stoppedAt: string | null;
  watched: boolean;
  resolution?: string | null;
  user?: {
    id: string;
    username: string;
  } | null;
}

interface TracearrHistoryResponse {
  data: TracearrHistoryRecord[];
  meta: {
    total: number;
    page: number;
    pageSize: number;
  };
}

interface TracearrHealth {
  status: string;
  version?: string;
}

export const TRACEARR_PAGE_SIZE = 100;

class TracearrAPI {
  private axios: AxiosInstance;

  constructor(settings: TracearrSettings) {
    this.axios = axios.create({
      baseURL: `${settings.useSsl ? 'https' : 'http'}://${settings.hostname}:${
        settings.port
      }${settings.urlBase ?? ''}/api/v1/public`,
      headers: { Authorization: `Bearer ${settings.apiKey}` },
      timeout: 30000,
    });
  }

  public async getHealth(): Promise<TracearrHealth> {
    try {
      return (await this.axios.get<TracearrHealth>('/health')).data;
    } catch (e) {
      logger.error('Something went wrong fetching Tracearr server status', {
        label: 'Tracearr API',
        errorMessage: e.message,
      });
      throw new Error(
        `[Tracearr] Failed to fetch Tracearr server status: ${e.message}`
      );
    }
  }

  /**
   * One page of play history. Tracearr can only narrow history by date,
   * so `startDate` (YYYY-MM-DD) is what keeps later syncs small.
   */
  public async getHistory({
    page,
    startDate,
  }: {
    page: number;
    startDate?: string;
  }): Promise<TracearrHistoryResponse> {
    try {
      return (
        await this.axios.get<TracearrHistoryResponse>('/history', {
          params: {
            page,
            pageSize: TRACEARR_PAGE_SIZE,
            ...(startDate ? { startDate } : {}),
          },
        })
      ).data;
    } catch (e) {
      logger.error('Something went wrong fetching history from Tracearr', {
        label: 'Tracearr API',
        errorMessage: e.message,
        page,
      });
      throw new Error(`[Tracearr] Failed to fetch history: ${e.message}`);
    }
  }
}

export default TracearrAPI;
