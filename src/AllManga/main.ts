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
  API_URL,
  CHAPTERS_QUERY,
  DETAILS_QUERY,
  DOMAIN,
  GENRES,
  LATEST_QUERY,
  PAGE_SIZE,
  PAGES_QUERY,
  POPULAR_QUERY,
  RANDOM_QUERY,
  SEARCH_QUERY,
  SORTING_OPTIONS,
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
    return [
      { id: "popular", title: "Popular", type: DiscoverSectionType.featured },
      {
        id: "popular_week",
        title: "Popular This Week",
        type: DiscoverSectionType.prominentCarousel,
      },
      {
        id: "popular_month",
        title: "Popular This Month",
        type: DiscoverSectionType.simpleCarousel,
      },
      { id: "latest", title: "Latest Updates", type: DiscoverSectionType.chapterUpdates },
      { id: "recommended", title: "Recommended", type: DiscoverSectionType.simpleCarousel },
      { id: "genres", title: "Genres", type: DiscoverSectionType.genres },
    ];
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const page = metadata?.page ?? 1;

    switch (section.id) {
      case "genres":
        return {
          items: GENRES.map((genre) => ({
            type: "genresCarouselItem",
            name: genre,
            searchQuery: { title: "", metadata: { genres: { [toGenreId(genre)]: "included" } } },
          })),
        };
      case "recommended": {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify({
            query: RANDOM_QUERY,
            variables: { format: "manga", allowAdult: getShowAdult() },
          }),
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
              search: { isManga: true, allowAdult: getShowAdult(), allowUnknown: false },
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
      default: {
        const body = await makeRequest({
          url: API_URL,
          method: "POST",
          body: JSON.stringify({
            query: POPULAR_QUERY,
            variables: {
              type: "manga",
              size: PAGE_SIZE,
              // The number of days, where 0 is all time
              dateRange:
                section.id === "popular_week" ? 7 : section.id === "popular_month" ? 30 : 0,
              page,
              allowAdult: getShowAdult(),
              allowUnknown: false,
            },
          }),
        });
        const { mangas, count } = parsePopular(body);
        return {
          items: mangas.map((manga): DiscoverSectionItem => {
            if (section.id !== "popular") {
              return {
                type:
                  section.id === "popular_week" ? "prominentCarouselItem" : "simpleCarouselItem",
                mangaId: manga.mangaId,
                title: manga.title,
                subtitle: manga.score && `★ ${manga.score}`,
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
    const included = filterGenres(query.metadata?.genres ?? {}, "included");
    const excluded = filterGenres(query.metadata?.genres ?? {}, "excluded");
    const body = await makeRequest({
      url: API_URL,
      method: "POST",
      body: JSON.stringify({
        query: SEARCH_QUERY,
        variables: {
          search: {
            query: title || null,
            sortBy: sortingOption?.id || null,
            genres: included.genres,
            excludeGenres: excluded.genres,
            tags: included.tags,
            excludeTags: excluded.tags,
            isManga: true,
            allowAdult: getShowAdult(),
            allowUnknown: false,
          },
          size: PAGE_SIZE,
          page,
          translationType: "sub",
          countryOrigin: query.metadata?.country?.[0] ?? "ALL",
        },
      }),
    });
    const mangas = parseMangaList(body);
    return {
      items: mangas.map((manga) => ({
        mangaId: manga.mangaId,
        title: manga.title,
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
    return {
      mangaId,
      mangaInfo: { ...parseMangaDetails(body), shareUrl: `${DOMAIN}/manga/${mangaId}` },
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
