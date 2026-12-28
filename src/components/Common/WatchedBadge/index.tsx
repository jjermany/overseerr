import Badge from '@app/components/Common/Badge';
import useWatched from '@app/hooks/useWatched';
import { CheckIcon, PlayIcon } from '@heroicons/react/24/solid';
import { defineMessages, useIntl } from 'react-intl';

const messages = defineMessages({
  watched: 'Watched',
  watchedpartial: 'Started Watching',
});

interface WatchedBadgeProps {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
}

/**
 * Tells the signed-in user they have watched this title. Renders nothing
 * for anyone who has not.
 */
const WatchedBadge = ({ tmdbId, mediaType }: WatchedBadgeProps) => {
  const intl = useIntl();
  const { getWatchedState } = useWatched();
  const state = getWatchedState(tmdbId, mediaType);

  if (!state) {
    return null;
  }

  return (
    <Badge badgeType={state === 'watched' ? 'light' : 'dark'}>
      <span
        className="flex items-center space-x-1"
        data-testid={`watched-badge-${state}`}
      >
        {state === 'watched' ? (
          <CheckIcon className="h-3 w-3" />
        ) : (
          <PlayIcon className="h-3 w-3" />
        )}
        <span>
          {intl.formatMessage(
            state === 'watched' ? messages.watched : messages.watchedpartial
          )}
        </span>
      </span>
    </Badge>
  );
};

export default WatchedBadge;
