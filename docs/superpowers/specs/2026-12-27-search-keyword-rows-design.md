# Search: title matches first, then "Like …" rows

## Intent

Searching for a theme such as "true crime" today only finds things _named_ True Crime. The search page should also surface titles _about_ the theme, without burying the exact title matches.

## Goals

- Title and name matches stay first, capped to one row, with "View more" opening the full grid that exists today.
- Below them, rows of popular movies and series tagged with the best-matching TMDB keyword, or genre when the text names one ("horror").
- Other close keyword matches are offered as chips that swap what the "Like …" rows show.
- People who match appear in their own row.

## Non-goals

- No change to the search box, to ID searches (`tmdb:123`, `imdb:tt…`), or to the keyword and genre browse pages.
- No new TMDB data is stored; nothing is added to the database.

## Anti-goals

- A search that matches no keyword or genre must look exactly as it does today.
- The page must not get slower to show title matches: related rows load independently of them.

## Approaches

1. **Reuse the existing sliders and browse endpoints (chosen).** One new endpoint, `GET /api/v1/search/related?query=`, returns the ranked keyword matches and any matching genre. The page renders the existing `MediaSlider` against the existing `/api/v1/discover/movies?keywords=` and `/api/v1/discover/tv?keywords=` endpoints (or `?genre=`), and "View more" links to the existing keyword and genre browse pages. Smallest change; every row and destination is code that already works.
2. **One merged "Like" endpoint** that interleaves movies and series by popularity. Gives a single mixed row, but there is no existing page for "View more" to open, so it needs a new browse page too.
3. **Fold keyword results into the main search response.** One request, but it slows title matches down by the extra TMDB calls and breaks paging of the existing grid.

Approach 1 means "Like …" is two rows (movies, series) rather than one. That is the trade for reusing the browse pages; it is my call, not something discussed.

## Behaviour

- `/search?query=X` with at least one keyword or genre match shows, in order: **Titles** (first page of title results, one row, "View more"), chips for the keyword/genre matches (first one selected), **Movies like "…"**, **Series like "…"**, **People** (only if any matched). Empty "like" rows are hidden.
- "View more" on Titles goes to `/search?query=X&view=all`, which is today's infinite grid.
- With no keyword or genre match, or for an ID search, the page is today's grid.
- Ranking of matches: a genre whose name equals the query first; then keywords whose name equals the query, then those starting with it, then the rest in TMDB's order. At most five are returned. Comparison ignores case and surrounding spaces.
- Genres are matched against the cached TMDB movie and TV genre lists in the user's language. A genre may exist for only one of movies/series; only that row shows.

## Left to the builder

- Component breakdown inside `src/components/Search`.
- Chip styling (follow existing tag/badge styles).
- Whether selected chip lives in the URL or component state.

## Also fixed here

`GET /api/v1/search` throws before its `try` when `query` is missing (`queryString.toLowerCase()`); return 400 instead.
