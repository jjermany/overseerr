import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/24/solid';
import type {
  EpisodeProgress,
  ProgressStage,
  RequestProgress as RequestProgressData,
} from '@server/lib/requestProgress';
import { useState } from 'react';
import { defineMessages, FormattedRelativeTime, useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages({
  searching: 'Searching',
  downloading: 'Downloading',
  importing: 'Importing',
  stalled: 'Stalled',
  waiting: 'Waiting for next episode',
  percentdone: '{percent}%',
  episodesready:
    '{ready} of {aired} {aired, plural, one {episode} other {episodes}} ready',
  episodecode: 'S{season}E{episode}',
  notfoundyet: 'Not found yet',
  airs: 'Airs {date}',
  airdateunknown: 'Air date not announced',
  showepisodes: 'Show episodes',
  hideepisodes: 'Hide episodes',
  progresslabel: 'Request progress',
});

interface RequestProgressProps {
  requestId: number;
  /** Bar and one line only, for small cards */
  compact?: boolean;
}

const ACTIVE_REFRESH_MS = 15000;
const IDLE_REFRESH_MS = 60000;

const stageColor: Partial<Record<ProgressStage, string>> = {
  searching: 'text-gray-300',
  downloading: 'text-indigo-300',
  importing: 'text-indigo-300',
  stalled: 'text-yellow-400',
  waiting: 'text-gray-300',
};

const pad = (value: number): string => String(value).padStart(2, '0');

const TimeLeft = ({ at }: { at?: string }) => {
  if (!at) {
    return null;
  }

  const seconds = Math.floor((new Date(at).getTime() - Date.now()) / 1000);

  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }

  return (
    <>
      {' · '}
      <FormattedRelativeTime
        value={seconds}
        updateIntervalInSeconds={1}
        numeric="auto"
      />
    </>
  );
};

const RequestProgress = ({
  requestId,
  compact = false,
}: RequestProgressProps) => {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);

  const { data } = useSWR<RequestProgressData | null>(
    `/api/v1/request/${requestId}/progress`,
    {
      refreshInterval: (current) =>
        !current
          ? 0
          : current.stage === 'downloading' || current.stage === 'importing'
          ? ACTIVE_REFRESH_MS
          : current.stage === 'searching' || current.stage === 'stalled'
          ? IDLE_REFRESH_MS
          : 0,
      revalidateOnFocus: true,
    }
  );

  // Pending and available are already said by the status badge
  if (!data || data.stage === 'pending' || data.stage === 'available') {
    return null;
  }

  const stageLabel = intl.formatMessage(
    messages[data.stage as Exclude<ProgressStage, 'pending' | 'available'>]
  );

  const describeEpisode = (episode: EpisodeProgress) => {
    switch (episode.state) {
      case 'downloading':
        return (
          <>
            {intl.formatMessage(messages.percentdone, {
              percent: episode.percent ?? 0,
            })}
            <TimeLeft at={episode.estimatedCompletionTime} />
          </>
        );
      case 'importing':
        return intl.formatMessage(messages.importing);
      case 'stalled':
        return intl.formatMessage(messages.stalled);
      case 'missing':
        return intl.formatMessage(messages.notfoundyet);
      default:
        return episode.airDate
          ? intl.formatMessage(messages.airs, {
              date: intl.formatDate(episode.airDate, {
                month: 'short',
                day: 'numeric',
              }),
            })
          : intl.formatMessage(messages.airdateunknown);
    }
  };

  return (
    <div className="mt-1 w-full text-xs" data-testid="request-progress">
      <div className="flex items-center justify-between">
        <span className={`font-semibold ${stageColor[data.stage] ?? ''}`}>
          {stageLabel}
        </span>
        <span className="ml-2 truncate text-gray-300">
          {data.episodes ? (
            intl.formatMessage(messages.episodesready, {
              ready: data.episodes.ready,
              aired: data.episodes.aired,
            })
          ) : data.percent !== null ? (
            <>
              {intl.formatMessage(messages.percentdone, {
                percent: data.percent,
              })}
              <TimeLeft at={data.estimatedCompletionTime} />
            </>
          ) : null}
        </span>
      </div>
      <div
        className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-700"
        role="progressbar"
        aria-label={intl.formatMessage(messages.progresslabel)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={data.percent ?? undefined}
        aria-valuetext={stageLabel}
      >
        {data.percent === null ? (
          <div className="h-full w-full animate-pulse bg-gray-500" />
        ) : (
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              data.stage === 'stalled' ? 'bg-yellow-500' : 'bg-indigo-500'
            }`}
            style={{ width: `${data.percent}%` }}
          />
        )}
      </div>
      {!compact && data.items.length > 0 && (
        <>
          <button
            type="button"
            className="mt-1 flex items-center text-gray-400 hover:text-white"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? (
              <ChevronUpIcon className="mr-1 h-3 w-3" />
            ) : (
              <ChevronDownIcon className="mr-1 h-3 w-3" />
            )}
            {intl.formatMessage(
              expanded ? messages.hideepisodes : messages.showepisodes
            )}
          </button>
          {expanded && (
            <ul className="mt-1 space-y-0.5">
              {data.items.map((episode) => (
                <li
                  key={`${episode.seasonNumber}-${episode.episodeNumber}`}
                  className="flex justify-between text-gray-300"
                >
                  <span className="font-medium text-gray-200">
                    {intl.formatMessage(messages.episodecode, {
                      season: pad(episode.seasonNumber),
                      episode: pad(episode.episodeNumber),
                    })}
                  </span>
                  <span
                    className={
                      episode.state === 'stalled' ? 'text-yellow-400' : ''
                    }
                  >
                    {describeEpisode(episode)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

export default RequestProgress;
