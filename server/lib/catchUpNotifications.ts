import type { SonarrEpisode } from '@server/api/servarr/sonarr';
import SonarrAPI from '@server/api/servarr/sonarr';
import TheMovieDb from '@server/api/themoviedb';
import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import { MediaRequest } from '@server/entity/MediaRequest';
import notificationManager, { Notification } from '@server/lib/notifications';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { getEpisodeAirDate } from '@server/subscriber/sonarrEpisodeDate';
import { truncate } from 'lodash';

// Requests being checked right now. The media subscriber and the scanners can
// both ask about the same request at the same moment; only one may notify.
const inFlight = new Set<number>();

/**
 * Tells the requester their series is ready once every episode that has aired
 * so far is downloaded, without waiting for the season to finish airing.
 * Specials are ignored. Sends at most once per request.
 */
export const notifyRequestCaughtUp = async (
  request: MediaRequest,
  is4k: boolean
): Promise<void> => {
  if (request.partialAvailabilityNotified || inFlight.has(request.id)) {
    return;
  }

  const media = request.media;
  const serviceId = media[is4k ? 'serviceId4k' : 'serviceId'];
  const externalServiceId =
    media[is4k ? 'externalServiceId4k' : 'externalServiceId'];

  if (serviceId === null || serviceId === undefined) {
    return;
  }

  if (externalServiceId === null || externalServiceId === undefined) {
    return;
  }

  const settings = getSettings();
  const sonarrSettings = settings.sonarr.find(
    (sonarr) => sonarr.id === serviceId
  );

  if (!sonarrSettings) {
    return;
  }

  inFlight.add(request.id);

  try {
    const sonarr = new SonarrAPI({
      apiKey: sonarrSettings.apiKey,
      url: SonarrAPI.buildUrl(sonarrSettings, '/api/v3'),
    });

    const series = await sonarr.getSeriesById(externalServiceId);
    const episodes = await sonarr.getEpisodesBySeriesId(
      series.id ?? externalServiceId
    );

    const episodesBySeason = new Map<number, SonarrEpisode[]>();

    for (const episode of episodes) {
      if (!episodesBySeason.has(episode.seasonNumber)) {
        episodesBySeason.set(episode.seasonNumber, []);
      }

      episodesBySeason.get(episode.seasonNumber)!.push(episode);
    }

    const now = Date.now();
    let hasAiredEpisodes = false;

    const allCaughtUp = request.seasons.every((seasonRequest) => {
      if (seasonRequest.seasonNumber === 0) {
        return true;
      }

      const sonarrSeason = series.seasons.find(
        (season) => season.seasonNumber === seasonRequest.seasonNumber
      );

      if (!sonarrSeason) {
        return false;
      }

      const seasonEpisodes =
        episodesBySeason.get(seasonRequest.seasonNumber) ?? [];

      const relevantEpisodes = seasonEpisodes.filter(
        (episode) => episode.monitored || episode.hasFile
      );

      if (relevantEpisodes.length === 0) {
        return false;
      }

      let airedEpisodeCount = 0;
      let downloadedAiredEpisodeCount = 0;

      for (const episode of relevantEpisodes) {
        const airDate = getEpisodeAirDate(episode);
        const rawAirDate = episode.airDateUtc ?? episode.airDate;
        const hasProvidedAirDate =
          typeof rawAirDate === 'string' && rawAirDate.trim().length > 0;

        const episodeHasAired =
          (airDate !== undefined && airDate <= now) ||
          (!hasProvidedAirDate && episode.hasFile);

        if (episodeHasAired) {
          airedEpisodeCount += 1;

          if (episode.hasFile) {
            downloadedAiredEpisodeCount += 1;
          }
        }
      }

      if (airedEpisodeCount > 0) {
        hasAiredEpisodes = true;
      }

      if (airedEpisodeCount === 0) {
        return false;
      }

      return downloadedAiredEpisodeCount >= airedEpisodeCount;
    });

    if (!hasAiredEpisodes || !allCaughtUp) {
      return;
    }

    const tmdb = new TheMovieDb();
    const tv = await tmdb.getTvShow({ tvId: media.tmdbId });

    const requestedSeasonNumbers = request.seasons
      .map((season) => season.seasonNumber)
      .filter((seasonNumber) => seasonNumber !== 0)
      .sort((a, b) => a - b);

    notificationManager.sendNotification(Notification.MEDIA_AVAILABLE, {
      event: `${is4k ? '4K ' : ''}Series Request Now Available`,
      subject: `${tv.name}${
        tv.first_air_date ? ` (${tv.first_air_date.slice(0, 4)})` : ''
      }`,
      message: truncate(tv.overview, {
        length: 500,
        separator: /\s/,
        omission: '…',
      }),
      notifyAdmin: false,
      notifySystem: true,
      notifyUser: request.requestedBy,
      image: tv.poster_path
        ? `https://image.tmdb.org/t/p/w600_and_h900_bestv2${tv.poster_path}`
        : undefined,
      media,
      extra:
        requestedSeasonNumbers.length > 0
          ? [
              {
                name: 'Requested Seasons',
                value: requestedSeasonNumbers.join(', '),
              },
            ]
          : undefined,
      request,
    });

    // Only the flag changes. Saving the entity would run the request
    // subscriber again, re-sending the approval notification and the
    // request to Sonarr.
    request.partialAvailabilityNotified = true;
    await getRepository(MediaRequest)
      .createQueryBuilder()
      .update(MediaRequest)
      .set({ partialAvailabilityNotified: true })
      .where('id = :id', { id: request.id })
      .callListeners(false)
      .execute();
  } catch (e) {
    logger.error('Unable to send catch-up notification', {
      label: 'Notifications',
      errorMessage: (e as Error).message,
      mediaId: request.media.id,
      requestId: request.id,
    });
  } finally {
    inFlight.delete(request.id);
  }
};

/**
 * Runs the catch-up check for every approved, not yet notified series request
 * on a title. Scanners call this after processing a show, because a season
 * that stays partially available while more episodes arrive changes no status
 * and so never reaches the media subscriber.
 */
export const checkCaughtUpRequests = async (mediaId: number): Promise<void> => {
  try {
    const requests = await getRepository(MediaRequest).find({
      relations: { media: true },
      where: {
        media: { id: mediaId },
        type: MediaType.TV,
        status: MediaRequestStatus.APPROVED,
        partialAvailabilityNotified: false,
      },
    });

    for (const request of requests) {
      await notifyRequestCaughtUp(request, request.is4k);
    }
  } catch (e) {
    logger.error('Unable to check requests for catch-up notifications', {
      label: 'Notifications',
      errorMessage: (e as Error).message,
      mediaId,
    });
  }
};
