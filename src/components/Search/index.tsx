import Header from '@app/components/Common/Header';
import ListView from '@app/components/Common/ListView';
import PageTitle from '@app/components/Common/PageTitle';
import SearchGrid from '@app/components/Search/SearchGrid';
import SearchOverview from '@app/components/Search/SearchOverview';
import { encodeURIExtraParams } from '@app/hooks/useDiscover';
import Error from '@app/pages/_error';
import type { RelatedSearchMatch } from '@server/lib/relatedSearch';
import type {
  MovieResult,
  PersonResult,
  TvResult,
} from '@server/models/Search';
import { useRouter } from 'next/router';
import { defineMessages, useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages({
  search: 'Search',
  searchresults: 'Search Results',
});

interface SearchPage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: (MovieResult | TvResult | PersonResult)[];
}

const Search = () => {
  const intl = useIntl();
  const router = useRouter();

  const query =
    typeof router.query.query === 'string' ? router.query.query : undefined;
  const showAll = router.query.view === 'all';
  const encodedQuery = query ? encodeURIExtraParams(query) : undefined;

  // What the search could mean as a theme (a genre, TMDB keywords). When there
  // is nothing, or it cannot be loaded, the page is the plain grid.
  const { data: related, error: relatedError } = useSWR<{
    results: RelatedSearchMatch[];
  }>(
    encodedQuery && !showAll
      ? `/api/v1/search/related?query=${encodedQuery}`
      : null,
    { revalidateOnFocus: false }
  );

  const matches = related?.results ?? [];
  const showOverview = !showAll && matches.length > 0;

  const { data: firstPage, error: firstPageError } = useSWR<SearchPage>(
    encodedQuery && showOverview
      ? `/api/v1/search?page=1&query=${encodedQuery}`
      : null,
    { revalidateOnFocus: false }
  );

  if (firstPageError) {
    return <Error statusCode={500} />;
  }

  const isResolvingLayout =
    !showAll && !!encodedQuery && !related && !relatedError;

  return (
    <>
      <PageTitle title={intl.formatMessage(messages.search)} />
      <div className="mt-1 mb-5">
        <Header>{intl.formatMessage(messages.searchresults)}</Header>
      </div>
      {isResolvingLayout || (showOverview && !firstPage) ? (
        <ListView isLoading isEmpty={false} onScrollBottom={() => undefined} />
      ) : showOverview && firstPage && query ? (
        <SearchOverview
          key={query}
          query={query}
          results={firstPage.results}
          hasMoreResults={firstPage.totalPages > 1}
          matches={matches}
        />
      ) : (
        <SearchGrid query={router.query.query} />
      )}
    </>
  );
};

export default Search;
