// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DiscoverSectionType,
  type AdvancedSearchForm,
  type Chapter,
  type ChapterDetails,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type MangaInfoExtra,
  type PagedResults,
  type Request,
  type SearchQuery,
  type SearchResultItem,
  type SortingOption,
  type SourceManga,
} from "@paperback/types";

import { SearchForm } from "./forms/search";
import { getShowAdult, SettingsForm } from "./forms/settings";
import {
  ADAPTATIONS_QUERY,
  API_URL,
  CHAPTERS_QUERY,
  DETAILS_QUERY,
  DOMAIN,
  GENRES,
  LATEST_QUERY,
  PAGE_SIZE,
  PAGES_QUERY,
  POPULAR_RANGES,
  POPULAR_QUERY,
  RANDOM_QUERY,
  RELATED_QUERY,
  SEARCH_QUERY,
  SEASONS,
  SORTING_OPTIONS,
  TAG_LIST_QUERY,
  TAGS_QUERY,
  TRENDING_QUERY,
  type PageMetadata,
  type SearchMetadata,
} from "./models";
import { cookieStorageInterceptor, mainInterceptor, mainRateLimiter, makeRequest } from "./network";
import {
  filterGenres,
  parseChapters,
  parseMangaDetails,
  parseMangaList,
  parsePages,
  parsePopular,
  parseRecommended,
  parseRelated,
  parseTags,
  parseUpdateDay,
  toGenreId,
} from "./parsers";
import type pbconfig from "./pbconfig";
import { loadChapterInWebView } from "./utils";

export class AllMangaExtension implements ExtensionImpl<typeof pbconfig> {
  async initialise(): Promise<void> {
    mainRateLimiter.registerInterceptor();
    cookieStorageInterceptor.registerInterceptor();
    mainInterceptor.registerInterceptor();
  }

  async cloudflareBypassCompleted(
    _request: Request,
    cookies: Cookie[],
    _localStorage: Record<string, string>,
  ): Promise<void> {
    for (const cookie of cookies) {
      if (/^_{0,2}cf/.test(cookie.name)) cookieStorageInterceptor.setCookie(cookie);
    }
  }

  async getSettingsForm(): Promise<Form> {
    return new SettingsForm();
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    const now = new Date();
    const year = now.getFullYear();
    // The website counts seasons by quarter, so winter starts in January
    const season = SEASONS[Math.floor(now.getMonth() / 3)];

    return [
      { id: "popular", title: "Popular All Time", type: DiscoverSectionType.featured },
      { id: "popular_ranges", title: "Popular", type: DiscoverSectionType.genres },
      { id: "year", title: `Manga ${year}`, type: DiscoverSectionType.simpleCarousel },
      { id: "trending", title: "Trending", type: DiscoverSectionType.simpleCarousel },
      { id: "recommended", title: "Recommended", type: DiscoverSectionType.simpleCarousel },
      { id: "latest", title: "Latest Updates", type: DiscoverSectionType.chapterUpdates },
      { id: "most_saved", title: "Most Saved", type: DiscoverSectionType.simpleCarousel },
      {
        id: "adaptations",
        title: `${season} ${year} Anime`,
        type: DiscoverSectionType.simpleCarousel,
      },
      { id: "tags", title: "Browse Tags", type: DiscoverSectionType.genres },
      { id: "most_boosted", title: "Most Boosted", type: DiscoverSectionType.simpleCarousel },
      { id: "genres", title: "Genres", type: DiscoverSectionType.genres },
    ];
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const page = metadata?.page ?? 1;
    const allowAdult = getShowAdult();
    const now = new Date();

    switch (section.id) {
      case "popular_ranges":
        return {
          items: POPULAR_RANGES.map((range) => ({
            type: "genresCarouselItem",
            name: range.title,
            searchQuery: { title: "", metadata: { popularRange: range.id } },
          })),
        };
      case "genres":
        return {
          items: GENRES.map((genre) => ({
            type: "genresCarouselItem",
            name: genre,
            searchQuery: { title: "", metadata: { genres: { [toGenreId(genre)]: "included" } } },
          })),
        };
      case "tags": {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify({ query: TAGS_QUERY, variables: { allowAdult } }),
        });
        return {
          items: parseTags(body).map((tag) => ({
            type: "genresCarouselItem",
            name: tag.name,
            searchQuery: { title: "", metadata: tag.metadata },
          })),
        };
      }
      case "recommended": {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify({ query: RANDOM_QUERY, variables: { format: "manga", allowAdult } }),
        });
        return {
          items: parseRecommended(body).map((manga) => ({
            type: "simpleCarouselItem",
            mangaId: manga.mangaId,
            title: manga.title,
            imageUrl: manga.imageUrl,
            contentRating: manga.contentRating,
          })),
        };
      }
      case "latest": {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify({
            query: LATEST_QUERY,
            variables: {
              search: { isManga: true, allowAdult, allowUnknown: false },
              size: PAGE_SIZE,
              page,
              translationType: "sub",
              countryOrigin: "ALL",
            },
          }),
        });
        const mangas = parseMangaList(body);
        return {
          items: mangas.flatMap((manga) =>
            manga.latestChapter
              ? {
                  type: "chapterUpdatesCarouselItem",
                  mangaId: manga.mangaId,
                  chapterId: manga.latestChapter,
                  title: manga.title,
                  subtitle: `Chapter ${manga.latestChapter}`,
                  imageUrl: manga.imageUrl,
                  publishDate: manga.publishDate,
                  contentRating: manga.contentRating,
                }
              : [],
          ),
          metadata: mangas.length === PAGE_SIZE ? { page: page + 1 } : undefined,
        };
      }
      case "year":
      case "most_saved":
      case "most_boosted":
      case "adaptations": {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify(
            section.id === "adaptations"
              ? {
                  query: ADAPTATIONS_QUERY,
                  variables: {
                    season: SEASONS[Math.floor(now.getMonth() / 3)],
                    year: now.getFullYear(),
                    size: PAGE_SIZE,
                    page,
                    allowAdult,
                  },
                }
              : {
                  query: SEARCH_QUERY,
                  variables: {
                    search: {
                      ...(section.id === "year"
                        ? { year: now.getFullYear(), sortBy: "Top", epRangeStart: 1 }
                        : {
                            siteRankSlot:
                              section.id === "most_saved" ? "bookmarked" : "boostedMonthly",
                          }),
                      isManga: true,
                      allowAdult,
                      allowUnknown: false,
                    },
                    size: PAGE_SIZE,
                    page,
                    translationType: "sub",
                    countryOrigin: "ALL",
                  },
                },
          ),
        });
        const mangas = parseMangaList(body);
        return {
          items: mangas.map((manga) => ({
            type: "simpleCarouselItem",
            mangaId: manga.mangaId,
            title: manga.title,
            subtitle: manga.subtitle,
            imageUrl: manga.imageUrl,
            contentRating: manga.contentRating,
          })),
          metadata: mangas.length === PAGE_SIZE ? { page: page + 1 } : undefined,
        };
      }
      default: {
        const variables = { type: "manga", size: PAGE_SIZE, page, allowAdult, allowUnknown: false };
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify(
            section.id === "trending"
              ? {
                  query: TRENDING_QUERY,
                  variables: { pageSearch: { ...variables, allowSameShow: false } },
                }
              : { query: POPULAR_QUERY, variables: { ...variables, dateRange: 0 } },
          ),
        });
        const { mangas, count } = parsePopular(body);
        return {
          items: mangas.map((manga): DiscoverSectionItem => {
            if (section.id !== "popular") {
              return {
                type: "simpleCarouselItem",
                mangaId: manga.mangaId,
                title: manga.title,
                subtitle: manga.subtitle,
                imageUrl: manga.imageUrl,
                contentRating: manga.contentRating,
              };
            }
            const score = manga.score && ({ symbol: "star.fill", text: manga.score } as const);
            const views = manga.views && ({ symbol: "flame.fill", text: manga.views } as const);
            return {
              type: "featuredCarouselItem",
              mangaId: manga.mangaId,
              title: manga.title,
              imageUrl: manga.imageUrl,
              supertitle:
                manga.chapterCount === undefined ? undefined : `${manga.chapterCount} Chapters`,
              infoItems:
                score && views ? [score, views] : score ? [score] : views ? [views] : undefined,
              contentRating: manga.contentRating,
            };
          }),
          metadata: count === PAGE_SIZE ? { page: page + 1 } : undefined,
        };
      }
    }
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<AdvancedSearchForm> {
    return new SearchForm(query.metadata);
  }

  async getSortingOptions(): Promise<SortingOption[]> {
    return SORTING_OPTIONS;
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
    sortingOption?: SortingOption,
  ): Promise<PagedResults<SearchResultItem>> {
    const title = query.title.trim();

    // A pasted link, or an ID such as "id:ex9vXC6gWYY9bGkSo", opens that manga
    const mangaId =
      /(?:mkissa|allmanga)\.to\/manga\/([^/?#]+)/i.exec(title)?.[1] ??
      /^id:\s*([a-z\d]{17}|[a-f\d]{24})$/i.exec(title)?.[1];
    if (mangaId) {
      const { mangaInfo } = await this.getMangaDetails(mangaId);
      return {
        items: [
          {
            mangaId,
            title: mangaInfo.primaryTitle,
            imageUrl: mangaInfo.thumbnailUrl,
            contentRating: mangaInfo.contentRating,
          },
        ],
      };
    }

    const page = metadata?.page ?? 1;
    const filters = query.metadata ?? {};
    const allowAdult = getShowAdult();
    if (filters.popularRange && !title) {
      const body = await makeRequest({
        url: API_URL,
        method: "POST",
        body: JSON.stringify({
          query: POPULAR_QUERY,
          variables: {
            type: "manga",
            size: PAGE_SIZE,
            page,
            dateRange: Number(filters.popularRange),
            allowAdult,
            allowUnknown: false,
          },
        }),
      });
      const { mangas, count } = parsePopular(body);
      return {
        items: mangas.map((manga) => ({
          mangaId: manga.mangaId,
          title: manga.title,
          subtitle: manga.subtitle,
          imageUrl: manga.imageUrl,
          contentRating: manga.contentRating,
        })),
        metadata: count === PAGE_SIZE ? { page: page + 1 } : undefined,
      };
    }

    const sortBy = sortingOption?.id || "Top";
    const included = filterGenres(filters.genres ?? {}, "included");
    const excluded = filterGenres(filters.genres ?? {}, "excluded");
    // Titles without chapters are left out, as the website lists many that nobody has uploaded
    const [minChapters = "1", maxChapters] = filters.chapterCount?.[0]?.split("-") ?? [];
    const updateDay = filters.updateDay?.[0];
    const body = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify(
        // The website's list of a tag has its own order and finds more titles than the search
        filters.tagSlug && !title && sortBy === "Top"
          ? {
              query: TAG_LIST_QUERY,
              variables: {
                search: {
                  slug: filters.tagSlug,
                  format: "manga",
                  limit: PAGE_SIZE,
                  page,
                  allowAdult,
                  allowUnknown: false,
                },
              },
            }
          : {
              query: SEARCH_QUERY,
              variables: {
                search: {
                  query: title || null,
                  sortBy,
                  genres: included.genres,
                  excludeGenres: excluded.genres,
                  tags: included.tags,
                  excludeTags: excluded.tags,
                  epRangeStart: Number(minChapters),
                  ...(maxChapters && { epRangeEnd: Number(maxChapters) }),
                  ...(updateDay && parseUpdateDay(updateDay)),
                  ...(filters.season?.[0] && { season: filters.season[0] }),
                  ...(filters.year && { year: Number(filters.year) }),
                  ...(filters.author && { authors: [filters.author] }),
                  ...(filters.magazine && { magazine: filters.magazine }),
                  isManga: true,
                  allowAdult,
                  allowUnknown: false,
                },
                size: PAGE_SIZE,
                page,
                translationType: "sub",
                countryOrigin: filters.country?.[0] ?? "ALL",
              },
            },
      ),
    });
    const mangas = parseMangaList(body);
    return {
      items: mangas.map((manga) => ({
        mangaId: manga.mangaId,
        title: manga.title,
        subtitle: manga.subtitle,
        imageUrl: manga.imageUrl,
        contentRating: manga.contentRating,
      })),
      metadata: mangas.length === PAGE_SIZE ? { page: page + 1 } : undefined,
    };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const body = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify({ query: DETAILS_QUERY, variables: { id: mangaId } }),
    });
    const { mangaInfo, authors, genres, relations } = parseMangaDetails(body);
    const ids = Object.keys(relations);
    const shareUrl = `${DOMAIN}/manga/${mangaId}`;
    if (ids.length === 0 && authors.length === 0 && genres.length === 0) {
      return { mangaId, mangaInfo: { ...mangaInfo, shareUrl } };
    }

    const relatedBody = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify({
        query: RELATED_QUERY,
        variables: {
          ids,
          authors,
          // Without an author or a genre, their searches would return every title
          hasAuthors: authors.length > 0,
          genres,
          hasGenres: genres.length > 0,
          allowAdult: getShowAdult(),
        },
      }),
    });
    const { related, byAuthor, similar } = parseRelated(relatedBody);
    const extras: MangaInfoExtra[] = [
      {
        type: "relation",
        id: "related",
        title: "Related Titles",
        items: related.map((item) => ({ ...item, subtitle: relations[item.id] })),
      },
      {
        type: "relation",
        id: "author",
        title: "More by the Author",
        items: byAuthor.filter(({ id }) => id !== mangaId && !(id in relations)),
      },
      {
        type: "relation",
        id: "similar",
        title: "You May Also Like",
        items: similar.filter(({ id }) => id !== mangaId && !(id in relations)),
      },
    ];

    return {
      mangaId,
      mangaInfo: {
        ...mangaInfo,
        extras: extras.filter(({ items }) => items.length > 0),
        shareUrl,
      },
    };
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const { mangaId } = sourceManga;
    const body = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify({
        query: CHAPTERS_QUERY,
        variables: { id: mangaId, showId: `manga@${mangaId}` },
      }),
    });
    return parseChapters(body).map((chapter) => ({ ...chapter, sourceManga }));
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const { chapterId, sourceManga } = chapter;
    let body = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify({
        query: PAGES_QUERY,
        variables: {
          mangaId: sourceManga.mangaId,
          translationType: "sub",
          chapterString: chapterId,
          limit: 10,
        },
      }),
    });
    // Reading quickly brings up a human check that only the website itself can pass
    if (body.includes("NEED_CAPTCHA")) {
      body = await loadChapterInWebView(sourceManga.mangaId, chapterId);
    }

    return { id: chapterId, mangaId: sourceManga.mangaId, pages: parsePages(body) };
  }
}

export const AllManga = new AllMangaExtension();
