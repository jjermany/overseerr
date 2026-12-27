import ListView from '@app/components/Common/ListView';
import useDiscover from '@app/hooks/useDiscover';
import Error from '@app/pages/_error';
import type {
  MovieResult,
  PersonResult,
  TvResult,
} from '@server/models/Search';

interface SearchGridProps {
  query?: string | string[];
}

/**
 * Every result for the search as an endless grid.
 */
const SearchGrid = ({ query }: SearchGridProps) => {
  const {
    isLoadingInitialData,
    isEmpty,
    isLoadingMore,
    isReachingEnd,
    titles,
    fetchMore,
    error,
  } = useDiscover<MovieResult | TvResult | PersonResult>(
    `/api/v1/search`,
    {
      query,
    },
    { hideAvailable: false }
  );

  if (error) {
    return <Error statusCode={500} />;
  }

  return (
    <ListView
      items={titles}
      isEmpty={isEmpty}
      isLoading={
        isLoadingInitialData || (isLoadingMore && (titles?.length ?? 0) > 0)
      }
      isReachingEnd={isReachingEnd}
      onScrollBottom={fetchMore}
    />
  );
};

export default SearchGrid;
