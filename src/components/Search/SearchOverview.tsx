import MediaSlider from '@app/components/MediaSlider';
import PersonCard from '@app/components/PersonCard';
import Slider from '@app/components/Slider';
import TitleCard from '@app/components/TitleCard';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import type { RelatedSearchMatch } from '@server/lib/relatedSearch';
import type {
  MovieResult,
  PersonResult,
  TvResult,
} from '@server/models/Search';
import Link from 'next/link';
import { useState } from 'react';
import { defineMessages, useIntl } from 'react-intl';

const messages = defineMessages({
  titles: 'Titles',
  people: 'People',
  related: 'Related',
  moviesLike: 'Movies like “{name}”',
  seriesLike: 'Series like “{name}”',
  genreMovies: '{name} Movies',
  genreSeries: '{name} Series',
});

type SearchResult = MovieResult | TvResult | PersonResult;

interface SearchOverviewProps {
  query: string;
  results: SearchResult[];
  hasMoreResults: boolean;
  matches: RelatedSearchMatch[];
}

const matchKey = (match: RelatedSearchMatch): string =>
  match.type === 'keyword'
    ? `keyword-${match.id}`
    : `genre-${match.movieGenreId ?? ''}-${match.tvGenreId ?? ''}`;

const displayName = (name: string): string =>
  name.length > 0 ? `${name[0].toUpperCase()}${name.substring(1)}` : name;

const SearchOverview = ({
  query,
  results,
  hasMoreResults,
  matches,
}: SearchOverviewProps) => {
  const intl = useIntl();
  const [selectedKey, setSelectedKey] = useState<string>();

  const selected =
    matches.find((match) => matchKey(match) === selectedKey) ?? matches[0];

  const titleResults = results.filter(
    (result): result is MovieResult | TvResult => result.mediaType !== 'person'
  );
  const personResults = results.filter(
    (result): result is PersonResult => result.mediaType === 'person'
  );

  const viewAllUrl = `/search?query=${encodeURIComponent(query)}&view=all`;

  const movieRow =
    selected.type === 'keyword'
      ? {
          title: intl.formatMessage(messages.moviesLike, {
            name: selected.name,
          }),
          extraParams: `keywords=${selected.id}`,
          linkUrl: `/discover/movies/keyword?keywords=${selected.id}`,
        }
      : selected.movieGenreId
      ? {
          title: intl.formatMessage(messages.genreMovies, {
            name: selected.name,
          }),
          extraParams: `genre=${selected.movieGenreId}`,
          linkUrl: `/discover/movies/genre/${selected.movieGenreId}`,
        }
      : undefined;

  const tvRow =
    selected.type === 'keyword'
      ? {
          title: intl.formatMessage(messages.seriesLike, {
            name: selected.name,
          }),
          extraParams: `keywords=${selected.id}`,
          linkUrl: `/discover/tv/keyword?keywords=${selected.id}`,
        }
      : selected.tvGenreId
      ? {
          title: intl.formatMessage(messages.genreSeries, {
            name: selected.name,
          }),
          extraParams: `genre=${selected.tvGenreId}`,
          linkUrl: `/discover/tv/genre/${selected.tvGenreId}`,
        }
      : undefined;

  return (
    <>
      {titleResults.length > 0 && (
        <>
          <div className="slider-header">
            {hasMoreResults ? (
              <Link href={viewAllUrl}>
                <a className="slider-title min-w-0 pr-16">
                  <span className="truncate">
                    {intl.formatMessage(messages.titles)}
                  </span>
                  <ArrowRightCircleIcon />
                </a>
              </Link>
            ) : (
              <div className="slider-title">
                <span>{intl.formatMessage(messages.titles)}</span>
              </div>
            )}
          </div>
          <Slider
            sliderKey="search-titles"
            isLoading={false}
            items={titleResults.map((title) =>
              title.mediaType === 'movie' ? (
                <TitleCard
                  key={`search-title-movie-${title.id}`}
                  id={title.id}
                  image={title.posterPath}
                  status={title.mediaInfo?.status}
                  summary={title.overview}
                  title={title.title}
                  userScore={title.voteAverage}
                  year={title.releaseDate}
                  mediaType={title.mediaType}
                  inProgress={
                    (title.mediaInfo?.downloadStatus ?? []).length > 0
                  }
                />
              ) : (
                <TitleCard
                  key={`search-title-tv-${title.id}`}
                  id={title.id}
                  image={title.posterPath}
                  status={title.mediaInfo?.status}
                  summary={title.overview}
                  title={title.name}
                  userScore={title.voteAverage}
                  year={title.firstAirDate}
                  mediaType={title.mediaType}
                  inProgress={
                    (title.mediaInfo?.downloadStatus ?? []).length > 0
                  }
                />
              )
            )}
          />
        </>
      )}
      <div className="slider-header">
        <div className="slider-title">
          <span>{intl.formatMessage(messages.related)}</span>
        </div>
      </div>
      <div className="mb-2 flex flex-wrap gap-2">
        {matches.map((match) => {
          const key = matchKey(match);
          const isSelected = matchKey(selected) === key;

          return (
            <button
              key={key}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedKey(key)}
              className={`inline-flex items-center rounded-full px-3 py-1 text-sm ring-1 transition ${
                isSelected
                  ? 'bg-indigo-600 text-white ring-indigo-500'
                  : 'bg-gray-800 text-gray-200 ring-gray-600 hover:bg-gray-700'
              }`}
            >
              {displayName(match.name)}
            </button>
          );
        })}
      </div>
      {movieRow && (
        <MediaSlider
          key={`related-movies-${matchKey(selected)}`}
          sliderKey={`related-movies-${matchKey(selected)}`}
          title={movieRow.title}
          url="/api/v1/discover/movies"
          extraParams={movieRow.extraParams}
          linkUrl={movieRow.linkUrl}
          hideWhenEmpty
        />
      )}
      {tvRow && (
        <MediaSlider
          key={`related-tv-${matchKey(selected)}`}
          sliderKey={`related-tv-${matchKey(selected)}`}
          title={tvRow.title}
          url="/api/v1/discover/tv"
          extraParams={tvRow.extraParams}
          linkUrl={tvRow.linkUrl}
          hideWhenEmpty
        />
      )}
      {personResults.length > 0 && (
        <>
          <div className="slider-header">
            <div className="slider-title">
              <span>{intl.formatMessage(messages.people)}</span>
            </div>
          </div>
          <Slider
            sliderKey="search-people"
            isLoading={false}
            items={personResults.map((person) => (
              <PersonCard
                key={`search-person-${person.id}`}
                personId={person.id}
                name={person.name}
                profilePath={person.profilePath}
              />
            ))}
          />
        </>
      )}
    </>
  );
};

export default SearchOverview;
