import useWatched from '@app/hooks/useWatched';
import { EyeIcon } from '@heroicons/react/20/solid';
import { defineMessages, useIntl } from 'react-intl';

const messages = defineMessages({
  watched: 'Watched',
  watchedprogress: 'Watched {watched} of {aired}',
  watchedpartial: 'Started Watching',
});

interface WatchedBadgeProps {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
}

/**
 * Tells the signed-in user they have watched this title, or how far into a
 * series they are. Renders nothing for anyone who has not started it.
 */
const WatchedBadge = ({ tmdbId, mediaType }: WatchedBadgeProps) => {
  const intl = useIntl();
  const { getWatched } = useWatched();
  const info = getWatched(tmdbId, mediaType);

  if (!info) {
    return null;
  }

  return (
    <span
      className={`inline-flex cursor-default items-center space-x-1 whitespace-nowrap rounded-full border px-2 text-xs font-semibold leading-5 ${
        info.state === 'watched'
          ? 'border-gray-100 bg-gray-100 text-gray-900'
          : 'border-gray-500 bg-gray-800 bg-opacity-80 text-gray-100'
      }`}
      data-testid={`watched-badge-${info.state}`}
    >
      <EyeIcon className="h-3.5 w-3.5" />
      <span>
        {info.state === 'watched'
          ? intl.formatMessage(messages.watched)
          : info.aired
          ? intl.formatMessage(messages.watchedprogress, {
              watched: info.watched,
              aired: info.aired,
            })
          : intl.formatMessage(messages.watchedpartial)}
      </span>
    </span>
  );
};

export default WatchedBadge;
