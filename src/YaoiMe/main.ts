/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  CloudflareError,
  CookieStorageInterceptor,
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
  type UpdateManager,
} from "@paperback/types";
import type { CheerioAPI } from "cheerio";

import {
  YaoiMeAdvancedSearchForm,
  YaoiMeSettingsForm,
  getPreferences,
  getSectionOrder,
  getVisibleSections,
} from "./forms";
import {
  GENRES,
  RELEVANCE_SORT,
  SECTION_DEFINITIONS,
  SECTIONS,
  SORT_OPTIONS,
  type MangaCard,
  type PageMetadata,
  type SearchMetadata,
  type SearchFilters,
  type SectionId,
  type TriState,
} from "./models";
import {
  YaoiMeInterceptor,
  YaoiMeRateLimiter,
  fetchBrowsePage,
  fetchDiscoverPage,
  fetchFiltersPage,
  fetchHomePage,
  fetchReaderChapter,
  fetchSeriesPage,
} from "./network";
import {
  hasNextPage,
  parseBrowseCards,
  parseChapters,
  parseSearchFilters,
  parseLinkedMangaId,
  parseHomeCards,
  parseMangaDetails,
  parseMangaId,
  toFeaturedItem,
  toGenreItem,
  toLatestItem,
  toProminentItem,
  toSearchResult,
  toPageUrls,
  toSimpleItem,
  toTagId,
} from "./parsers";
import type YaoiMeConfig from "./pbconfig";
import { unsealPages } from "./utils";

class YaoiMeExtension implements ExtensionImpl<typeof YaoiMeConfig> {
  private rateLimiter = new YaoiMeRateLimiter("rateLimiter", {
    numberOfRequests: 5,
    bufferInterval: 2,
    ignoreImages: true,
  });
  private cookieStorageInterceptor = new CookieStorageInterceptor({ storage: "stateManager" });
  private interceptor = new YaoiMeInterceptor("main");
  private homePromise?: Promise<CheerioAPI>;
  private filtersPromise?: Promise<SearchFilters>;
  private openedTitle?: { mangaId: string; page: CheerioAPI };

  async initialise(): Promise<void> {
    this.rateLimiter.registerInterceptor();
    this.cookieStorageInterceptor.registerInterceptor();
    this.interceptor.registerInterceptor();
  }

  async cloudflareBypassCompleted(
    _request: Request,
    cookies: Cookie[],
    _localStorage: Record<string, string>,
  ): Promise<void> {
    for (const cookie of cookies) {
      if (cookie.expires && cookie.expires.getTime() <= Date.now()) continue;
      this.cookieStorageInterceptor.setCookie(cookie);
    }
    this.clearMemos();
  }

  private clearMemos = (): void => {
    this.homePromise = undefined;
    this.filtersPromise = undefined;
    this.openedTitle = undefined;
  };

  async getSettingsForm(): Promise<Form> {
    return new YaoiMeSettingsForm(getPreferences(), getVisibleSections(), this.clearMemos);
  }

  // Discover asks for its sections on every refresh, so the home page is fetched fresh each time.
  async getDiscoverSections(): Promise<DiscoverSection[]> {
    this.homePromise = undefined;
    const visible = new Set(getVisibleSections());
    return getSectionOrder()
      .filter((id) => visible.has(id))
      .map((id) => SECTION_DEFINITIONS[id]);
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    switch (section.id) {
      case SECTIONS.GENRES:
        return { items: GENRES.map(toGenreItem) };
      case SECTIONS.POPULAR:
        return this.getHomeRow(section.id, metadata, (card) => [toFeaturedItem(card)]);
      case SECTIONS.LATEST:
        return this.getHomeRow(section.id, metadata, (card) => {
          const item = toLatestItem(card);
          return item ? [item] : [];
        });
      case SECTIONS.BOOKMARKED:
        return this.getHomeRow(section.id, metadata, (card) => [toFeaturedItem(card, true)]);
      case SECTIONS.BINGE:
      case SECTIONS.HIDDEN_GEMS:
        return this.getHomeRow(section.id, metadata, (card) => [toProminentItem(card)]);
      case SECTIONS.TRENDING:
      case SECTIONS.TOP_RATED:
      case SECTIONS.TALKED:
      case SECTIONS.RISING:
        return this.getHomeRow(section.id, metadata, (card) => [toSimpleItem(card)]);
      default:
        return { items: [] };
    }
  }

  // Every row starts from the one home page, shared by the sections loading together, and carries on
  // with its own full list. Latest has the browse list for that, and popular has none.
  private async getHomeRow(
    section: SectionId,
    metadata: PageMetadata | undefined,
    toItems: (card: MangaCard) => DiscoverSectionItem[],
  ): Promise<PagedResults<DiscoverSectionItem>> {
    if (!metadata) {
      const $ = await (this.homePromise ??= fetchHomePage().catch((error: unknown) => {
        this.homePromise = undefined;
        throw error;
      }));
      const cards = parseHomeCards($, section);
      const items = cards.flatMap(toItems);
      if (section === SECTIONS.POPULAR) return { items };
      if (cards.length) {
        return { items, metadata: { page: 1, shown: cards.map((card) => card.mangaId) } };
      }
    }
    const page = metadata?.page ?? 1;
    const $ = await (section === SECTIONS.LATEST
      ? fetchBrowsePage(page, "", this.withPreferences(), SORT_OPTIONS[0].id)
      : fetchDiscoverPage(section, page));
    const shown = metadata?.shown ?? [];
    return {
      items: parseBrowseCards($)
        .filter((card) => !shown.includes(card.mangaId))
        .flatMap(toItems),
      ...(hasNextPage($, page) ? { metadata: { page: page + 1, shown } } : {}),
    };
  }

  private getSearchFilters(): Promise<SearchFilters> {
    return (this.filtersPromise ??= fetchFiltersPage()
      .then(parseSearchFilters)
      .catch((error: unknown) => {
        this.filtersPromise = undefined;
        throw error;
      }));
  }

  async getSortingOptions(query: SearchQuery<SearchMetadata>): Promise<SortingOption[]> {
    return query.title.trim() ? [RELEVANCE_SORT, ...SORT_OPTIONS] : SORT_OPTIONS;
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<AdvancedSearchForm> {
    return new YaoiMeAdvancedSearchForm(query, getPreferences(), await this.getSearchFilters());
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
    sortingOption?: SortingOption,
  ): Promise<PagedResults<SearchResultItem>> {
    const pasted = await this.resolveUrlQuery(query.title);
    if (pasted) return pasted;
    const page = metadata?.page ?? 1;
    const sort = sortingOption ?? (await this.getSortingOptions(query))[0];
    const $ = await fetchBrowsePage(
      page,
      query.title,
      this.withPreferences(query.metadata),
      sort.id,
    );
    return {
      items: parseBrowseCards($).map(toSearchResult),
      ...(hasNextPage($, page) ? { metadata: { page: page + 1 } } : {}),
    };
  }

  private withPreferences(metadata?: SearchMetadata): SearchMetadata {
    const preferences = getPreferences();
    // What the settings hide stays out of a search, unless the search asks for it by name.
    const excluded = (ids: string[], chosen: TriState = {}): TriState => {
      const named = Object.keys(chosen).map((id) => id.toLowerCase());
      const hidden = ids.filter((id) => !named.includes(id.toLowerCase()));
      return { ...Object.fromEntries(hidden.map((id) => [id, "excluded"] as const)), ...chosen };
    };
    // A genre typed among the hidden tags filters on the genre parameter.
    const hiddenTags = preferences.hiddenTags.map((name) => toTagId(name).toLowerCase());
    const hiddenGenres = GENRES.map(({ id }) => id).filter(
      (id) => preferences.hiddenGenres.includes(id) || hiddenTags.includes(id.toLowerCase()),
    );
    return {
      languages: preferences.chapterLanguages,
      ratings: preferences.contentRatings,
      types: preferences.contentTypes,
      ...metadata,
      genres: excluded(hiddenGenres, metadata?.genres),
      tags: excluded(
        preferences.hiddenTags
          .map(toTagId)
          .filter((id) => !GENRES.some((genre) => genre.id.toLowerCase() === id.toLowerCase())),
        metadata?.tags,
      ),
    };
  }

  private async resolveUrlQuery(
    query: string,
  ): Promise<PagedResults<SearchResultItem> | undefined> {
    const url = query
      .trim()
      .match(
        /^https?:\/\/(?:www\.)?yaoi\.me\/(?:series\/\d+(?:\/[a-zA-Z0-9._~-]+)?|chapter\/\d+\/\d+)\/?(?:[?#].*)?$/i,
      )?.[0];
    if (!url) return undefined;
    let mangaId = parseMangaId(url);
    let $ = await fetchSeriesPage(url.replace(/^https?:\/\/(?:www\.)?yaoi\.me/i, ""));
    if (!mangaId) {
      mangaId = parseLinkedMangaId($);
      if (!mangaId) throw new Error("No series link found on this chapter page.");
      $ = await fetchSeriesPage(mangaId);
    } else {
      mangaId = parseLinkedMangaId($) || mangaId;
    }
    const manga = parseMangaDetails($, mangaId);
    return {
      items: [
        {
          mangaId,
          title: manga.mangaInfo.primaryTitle,
          imageUrl: manga.mangaInfo.thumbnailUrl,
          contentRating: manga.mangaInfo.contentRating,
        },
      ],
    };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    // The page holds the chapters too, and the app asks for those next.
    const page = await fetchSeriesPage(mangaId);
    this.openedTitle = { mangaId, page };
    return parseMangaDetails(page, mangaId);
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const preferences = getPreferences();
    const opened = this.openedTitle;
    this.openedTitle = undefined;
    return parseChapters(
      await (opened?.mangaId === sourceManga.mangaId
        ? opened.page
        : fetchSeriesPage(sourceManga.mangaId)),
      sourceManga,
      preferences.chapterLanguages,
      preferences.deduplicateChapters,
    );
  }

  async processTitlesForUpdates(updateManager: UpdateManager): Promise<void> {
    this.openedTitle = undefined;
    const [first] = updateManager.getQueuedItems();
    if (!first) return;
    try {
      await fetchSeriesPage(first.mangaId);
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
    }
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const { pages, sealed } = await fetchReaderChapter(chapter.chapterId);
    const hashes = sealed ? await unsealPages(sealed) : pages.map(({ hash }) => hash ?? "");
    // A gap would read as a page the chapter never had.
    if (!pages.length || hashes.length !== pages.length || hashes.some((hash) => !hash)) {
      throw new Error("yaoi.me did not return every page of this chapter.");
    }
    return {
      id: chapter.chapterId,
      mangaId: chapter.sourceManga.mangaId,
      pages: toPageUrls(pages, hashes),
    };
  }
}

export const YaoiMe = new YaoiMeExtension();
