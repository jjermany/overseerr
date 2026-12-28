import RadarrAPI from '@server/api/servarr/radarr';
import SonarrAPI from '@server/api/servarr/sonarr';
import { MediaType } from '@server/constants/media';
import type { RadarrSettings, SonarrSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { uniqWith } from 'lodash';

interface EpisodeNumberResult {
  seasonNumber: number;
  episodeNumber: number;
  absoluteEpisodeNumber: number;
  id: number;
}
export interface DownloadingItem {
  mediaType: MediaType;
  externalId: number;
  size: number;
  sizeLeft: number;
  status: string;
  trackedDownloadStatus: string;
  trackedDownloadState: string;
  timeLeft: string;
  estimatedCompletionTime: Date;
  title: string;
  episode?: EpisodeNumberResult;
}

// How long an on-demand refresh leaves a server alone after it failed
const FAILURE_BACKOFF_MS = 30 * 1000;

class DownloadTracker {
  private radarrServers: Record<number, DownloadingItem[]> = {};
  private sonarrServers: Record<number, DownloadingItem[]> = {};
  private fetchedAt = new Map<string, number>();
  private retryAfter = new Map<string, number>();
  private refreshing = new Map<string, Promise<void>>();

  public getMovieProgress(
    serverId: number,
    externalServiceId: number
  ): DownloadingItem[] {
    if (!this.radarrServers[serverId]) {
      return [];
    }

    return this.radarrServers[serverId].filter(
      (item) => item.externalId === externalServiceId
    );
  }

  public getSeriesProgress(
    serverId: number,
    externalServiceId: number
  ): DownloadingItem[] {
    if (!this.sonarrServers[serverId]) {
      return [];
    }

    return this.sonarrServers[serverId].filter(
      (item) => item.externalId === externalServiceId
    );
  }

  public async resetDownloadTracker() {
    this.radarrServers = {};
  }

  /**
   * Fetch one server's queue now, unless it was fetched less than `maxAgeMs`
   * ago. Used while somebody is watching a request's progress, so the queue
   * is fresher than the scheduled sync without polling when nobody looks.
   * Concurrent callers share one fetch.
   */
  public refreshServer(
    mediaType: MediaType,
    serverId: number,
    maxAgeMs: number
  ): Promise<void> {
    const key = `${mediaType}-${serverId}`;
    const running = this.refreshing.get(key);

    if (running) {
      return running;
    }

    const now = Date.now();

    if (
      now - (this.fetchedAt.get(key) ?? 0) < maxAgeMs ||
      now < (this.retryAfter.get(key) ?? 0)
    ) {
      return Promise.resolve();
    }

    const settings = getSettings();
    let fetch: Promise<void> | undefined;

    if (mediaType === MediaType.MOVIE) {
      const server = settings.radarr.find((radarr) => radarr.id === serverId);

      if (server?.syncEnabled) {
        fetch = this.fetchRadarrQueue(server);
      }
    } else {
      const server = settings.sonarr.find((sonarr) => sonarr.id === serverId);

      if (server?.syncEnabled) {
        fetch = this.fetchSonarrQueue(server);
      }
    }

    if (!fetch) {
      return Promise.resolve();
    }

    const refresh = fetch.finally(() => this.refreshing.delete(key));

    this.refreshing.set(key, refresh);

    return refresh;
  }

  private markFetched(mediaType: MediaType, serverId: number, ok: boolean) {
    const key = `${mediaType}-${serverId}`;

    this.fetchedAt.set(key, Date.now());

    if (ok) {
      this.retryAfter.delete(key);
    } else {
      this.retryAfter.set(key, Date.now() + FAILURE_BACKOFF_MS);
    }
  }

  private async fetchRadarrQueue(server: RadarrSettings): Promise<void> {
    const radarr = new RadarrAPI({
      apiKey: server.apiKey,
      url: RadarrAPI.buildUrl(server, '/api/v3'),
    });

    try {
      const queueItems = await radarr.getQueue();

      this.radarrServers[server.id] = queueItems.map((item) => ({
        externalId: item.movieId,
        estimatedCompletionTime: new Date(item.estimatedCompletionTime),
        mediaType: MediaType.MOVIE,
        size: item.size,
        sizeLeft: item.sizeleft,
        status: item.status,
        trackedDownloadStatus: item.trackedDownloadStatus,
        trackedDownloadState: item.trackedDownloadState,
        timeLeft: item.timeleft,
        title: item.title,
      }));
      this.markFetched(MediaType.MOVIE, server.id, true);

      if (queueItems.length > 0) {
        logger.debug(
          `Found ${queueItems.length} item(s) in progress on Radarr server: ${server.name}`,
          { label: 'Download Tracker' }
        );
      }
    } catch {
      this.markFetched(MediaType.MOVIE, server.id, false);
      logger.error(`Unable to get queue from Radarr server: ${server.name}`, {
        label: 'Download Tracker',
      });
    }
  }

  private async fetchSonarrQueue(server: SonarrSettings): Promise<void> {
    const sonarr = new SonarrAPI({
      apiKey: server.apiKey,
      url: SonarrAPI.buildUrl(server, '/api/v3'),
    });

    try {
      const queueItems = await sonarr.getQueue();

      this.sonarrServers[server.id] = queueItems.map((item) => ({
        externalId: item.seriesId,
        estimatedCompletionTime: new Date(item.estimatedCompletionTime),
        mediaType: MediaType.TV,
        size: item.size,
        sizeLeft: item.sizeleft,
        status: item.status,
        trackedDownloadStatus: item.trackedDownloadStatus,
        trackedDownloadState: item.trackedDownloadState,
        timeLeft: item.timeleft,
        title: item.title,
        episode: item.episode,
      }));
      this.markFetched(MediaType.TV, server.id, true);

      if (queueItems.length > 0) {
        logger.debug(
          `Found ${queueItems.length} item(s) in progress on Sonarr server: ${server.name}`,
          { label: 'Download Tracker' }
        );
      }
    } catch {
      this.markFetched(MediaType.TV, server.id, false);
      logger.error(`Unable to get queue from Sonarr server: ${server.name}`, {
        label: 'Download Tracker',
      });
    }
  }

  public updateDownloads() {
    this.updateRadarrDownloads();
    this.updateSonarrDownloads();
  }

  private async updateRadarrDownloads() {
    const settings = getSettings();

    // Remove duplicate servers
    const filteredServers = uniqWith(settings.radarr, (radarrA, radarrB) => {
      return (
        radarrA.hostname === radarrB.hostname &&
        radarrA.port === radarrB.port &&
        radarrA.baseUrl === radarrB.baseUrl
      );
    });

    // Load downloads from Radarr servers
    Promise.all(
      filteredServers.map(async (server) => {
        if (server.syncEnabled) {
          await this.fetchRadarrQueue(server);

          // Duplicate this data to matching servers
          const matchingServers = settings.radarr.filter(
            (rs) =>
              rs.hostname === server.hostname &&
              rs.port === server.port &&
              rs.baseUrl === server.baseUrl &&
              rs.id !== server.id
          );

          if (matchingServers.length > 0) {
            logger.debug(
              `Matching download data to ${matchingServers.length} other Radarr server(s)`,
              { label: 'Download Tracker' }
            );
          }

          matchingServers.forEach((ms) => {
            if (ms.syncEnabled) {
              this.radarrServers[ms.id] = this.radarrServers[server.id];
            }
          });
        }
      })
    );
  }

  private async updateSonarrDownloads() {
    const settings = getSettings();

    // Remove duplicate servers
    const filteredServers = uniqWith(settings.sonarr, (sonarrA, sonarrB) => {
      return (
        sonarrA.hostname === sonarrB.hostname &&
        sonarrA.port === sonarrB.port &&
        sonarrA.baseUrl === sonarrB.baseUrl
      );
    });

    // Load downloads from Sonarr servers
    Promise.all(
      filteredServers.map(async (server) => {
        if (server.syncEnabled) {
          await this.fetchSonarrQueue(server);

          // Duplicate this data to matching servers
          const matchingServers = settings.sonarr.filter(
            (ss) =>
              ss.hostname === server.hostname &&
              ss.port === server.port &&
              ss.baseUrl === server.baseUrl &&
              ss.id !== server.id
          );

          if (matchingServers.length > 0) {
            logger.debug(
              `Matching download data to ${matchingServers.length} other Sonarr server(s)`,
              { label: 'Download Tracker' }
            );
          }

          matchingServers.forEach((ms) => {
            if (ms.syncEnabled) {
              this.sonarrServers[ms.id] = this.sonarrServers[server.id];
            }
          });
        }
      })
    );
  }
}

const downloadTracker = new DownloadTracker();

export default downloadTracker;
