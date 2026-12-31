/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  BasicRateLimiter,
  CookieStorageInterceptor,
  DiscoverSectionType,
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

import { ToonkotsuSearchForm } from "./forms/search";
import {
  getDeduplicateChapters,
  getHiddenUploads,
  getGenreSpotlight,
  getHiddenGroups,
  getHiddenSections,
  getPlatformSpotlight,
  getSectionOrder,
  getSettings,
  getShowSpoilers,
  ToonkotsuSettingsForm,
} from "./forms/settings";
import {
  CHIPS,
  GENRE_CHOICES,
  PLATFORMS,
  ROTATE,
  ROTATING_GENRES,
  ROTATING_PLATFORM_COUNT,
  SECTION_DEFINITIONS,
  SECTIONS,
  SORT_OPTIONS,
  TYPE_OPTIONS,
  type Card,
  type CardList,
  type ListId,
  type PageMetadata,
  type SearchMetadata,
  type SectionId,
  type Settings,
  type SiteTag,
  type TriState,
} from "./models";
import {
  fetchBrowse,
  countPages,
  fetchChapters,
  fetchCovers,
  fetchLatest,
  fetchList,
  fetchGroups,
  fetchPublishers,
  fetchTags,
  fetchTitlePayload,
  needsDirectPages,
  pageUrl,
  resolveTitleId,
  ToonkotsuInterceptor,
  withLatest,
} from "./network";
import {
  allows,
  blockedGroupKeys,
  creatorSlug,
  creditOf,
  fromChapterId,
  fromId,
  isBlocked,
  OLD_ID_REGEX,
  parseChapters,
  parseMangaDetails,
  parseMangaIdFromUrl,
  toCarouselItem,
  toChapterUpdateItem,
  toFeaturedItem,
  toSearchResult,
  toId,
} from "./parsers";
import type ToonkotsuConfig from "./pbconfig";

type Params = Record<string, string | number | undefined>;

interface Listing {
  cards: Card[];
  hasNext: boolean;
  shown: Settings;
}

const todays = <T>(choices: T[]): T =>
  choices[Math.floor(Date.now() / 86_400_000) % choices.length] as T;

const currentYear = () => new Date().getFullYear();

const years = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, index) => from - index);

const joined = (values: string[]) => values.join(",") || undefined;

const withState = (tags: TriState = {}, state: TriState[string]) =>
  Object.keys(tags).filter((id) => tags[id] === state);

const chip = (name: string, metadata: SearchMetadata): DiscoverSectionItem => ({
  type: "genresCarouselItem",
  name,
  searchQuery: { title: "", metadata },
});

const pagedList = (list: CardList, page: number) => page < (list.pages ?? 0);

class ToonkotsuExtension implements ExtensionImpl<typeof ToonkotsuConfig> {
  rateLimiter = new BasicRateLimiter("rateLimiter", {
    numberOfRequests: 5,
    bufferInterval: 1,
    ignoreImages: true,
  });
  cookieStorageInterceptor = new CookieStorageInterceptor({ storage: "stateManager" });
  interceptor = new ToonkotsuInterceptor("main");
  private tagsPromise?: Promise<SiteTag[]>;
  private publishersPromise?: Promise<string[]>;
  private groupsPromise?: Promise<string[]>;
  // Shared so concurrent lookups of one previous-site id make one request.
  private titleIds: Record<string, Promise<string>> = {};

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
      if (!cookie.expires || cookie.expires.getTime() > Date.now()) {
        this.cookieStorageInterceptor.setCookie(cookie);
      }
    }
    this.tagsPromise = undefined;
    this.publishersPromise = undefined;
    this.groupsPromise = undefined;
  }

  private getTags() {
    return (this.tagsPromise ??= fetchTags());
  }

  private getPublishers() {
    return (this.publishersPromise ??= fetchPublishers());
  }

  private getGroups() {
    return (this.groupsPromise ??= fetchGroups());
  }

  // The previous site's ids still resolve, and the app then keeps the current one.
  private resolveId(mangaId: string): Promise<string> {
    return OLD_ID_REGEX.test(mangaId)
      ? (this.titleIds[mangaId] ??= resolveTitleId(mangaId))
      : Promise.resolve(mangaId);
  }

  async getSettingsForm(): Promise<Form> {
    const [tags, publishers, groups] = await Promise.all([
      this.getTags(),
      this.getPublishers(),
      this.getGroups(),
    ]);
    return new ToonkotsuSettingsForm(tags, publishers, groups);
  }

  // A spotlight's choice is part of its id, so a title fetched later still matches its items.
  async getDiscoverSections(): Promise<DiscoverSection[]> {
    const hidden = new Set(getHiddenSections());
    return getSectionOrder()
      .filter((id) => !hidden.has(id))
      .map((id) => {
        const section = { id, ...SECTION_DEFINITIONS[id] };
        if (id === SECTIONS.GENRE) {
          const choice = getGenreSpotlight();
          if (choice === CHIPS) return { ...section, type: DiscoverSectionType.genres };
          const genre = choice === ROTATE ? todays(ROTATING_GENRES) : choice;
          return {
            ...section,
            id: `${id}:${GENRE_CHOICES.indexOf(genre)}`,
            title: `Most Popular ${genre}`,
          };
        }
        if (id === SECTIONS.PLATFORM) {
          const choice = getPlatformSpotlight();
          if (choice === CHIPS) return { ...section, type: DiscoverSectionType.genres };
          const index =
            choice === ROTATE
              ? todays([...PLATFORMS.keys()].slice(0, ROTATING_PLATFORM_COUNT))
              : PLATFORMS.findIndex(([, publisher]) => publisher === choice);
          return {
            ...section,
            id: `${id}:${index}`,
            title: `Most Popular on ${PLATFORMS[index]?.[0] ?? choice}`,
          };
        }
        return section;
      });
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const [id, choice] = section.id.split(":") as [SectionId, string | undefined];
    const page = metadata?.page ?? 1;
    const chips = this.chipsFor(id);
    if (chips) return { items: await chips };

    const settings = getSettings();
    if (id === SECTIONS.LATEST) {
      const { items = [] } = await fetchLatest(page - 1);
      const blocked = blockedGroupKeys(getHiddenGroups());
      return {
        items: items.flatMap(({ manga, chapters = [] }) => {
          const chapter = chapters.find((entry) => !isBlocked(entry, blocked));
          return chapter && allows(manga, settings)
            ? [
                toChapterUpdateItem(manga, settings, {
                  id: chapter.id,
                  label: [
                    chapter.number == null ? chapter.title : `Ch. ${chapter.number}`,
                    creditOf(chapter),
                  ]
                    .filter(Boolean)
                    .join(" • "),
                  date: chapter.date,
                }),
              ]
            : [];
        }),
        metadata: items.length ? { page: page + 1 } : undefined,
      };
    }

    const { cards, hasNext, shown } = await this.sectionCards(id, choice, page, settings);
    let items: DiscoverSectionItem[];
    if (section.type === DiscoverSectionType.featured) {
      const genres = new Set(
        (await this.getTags()).filter(({ group }) => group === "genre").map(({ name }) => name),
      );
      // A rank is the site's position, so a title the settings hide leaves its number unused.
      items = cards.flatMap((card, index) =>
        allows(card, shown)
          ? [toFeaturedItem(card, settings, genres, id === SECTIONS.WEEK ? index + 1 : undefined)]
          : [],
      );
    } else {
      const visible = await withLatest(cards.filter((card) => allows(card, shown)));
      items =
        id === SECTIONS.UPDATED
          ? visible.flatMap((card) =>
              card.latest ? [toChapterUpdateItem(card, settings, card.latest)] : [],
            )
          : visible.map((card) =>
              toCarouselItem(
                card,
                settings,
                section.type === DiscoverSectionType.prominentCarousel
                  ? "prominentCarouselItem"
                  : "simpleCarouselItem",
              ),
            );
    }
    return { items, metadata: hasNext ? { page: page + 1 } : undefined };
  }

  // Chip rows open a search; the rankings are named by `list`, everything else is browse.
  private chipsFor(id: SectionId): Promise<DiscoverSectionItem[]> | undefined {
    const yearChips = (sort: string, from: number, to: number) =>
      years(from, to).map((year) => chip(String(year), { sort, year: String(year) }));
    const listChip = (name: string, list: ListId) => chip(name, { list });
    switch (id) {
      case SECTIONS.POPULAR:
        return Promise.resolve([
          listChip("Today", "popular:day"),
          listChip("This Month", "popular:month"),
          listChip("All Time", "popular:all"),
        ]);
      case SECTIONS.MOST_READ:
        return Promise.resolve([
          listChip("All Time", "top:followed"),
          ...yearChips("follows", currentYear(), currentYear() - 4),
        ]);
      case SECTIONS.TOP_RATED:
        return Promise.resolve([
          listChip("All Time", "top:rated"),
          ...yearChips("rating", currentYear(), currentYear() - 4),
        ]);
      case SECTIONS.MOST_VIEWED:
        return Promise.resolve([
          listChip("This Week", "views:7"),
          listChip("This Month", "views:30"),
          listChip("90 Days", "views:90"),
        ]);
      case SECTIONS.BEST_OF:
        return Promise.resolve(yearChips("rating", currentYear(), 1990));
      case SECTIONS.FORMAT:
        return Promise.resolve(
          TYPE_OPTIONS.map(({ id: type, title }) =>
            chip(title, { types: [type], sort: "follows" }),
          ),
        );
      case SECTIONS.GENRE:
        return getGenreSpotlight() === CHIPS
          ? Promise.resolve(
              GENRE_CHOICES.map((genre) =>
                chip(genre, { tags: { [toId(genre)]: "included" }, sort: "follows" }),
              ),
            )
          : undefined;
      case SECTIONS.PLATFORM:
        return getPlatformSpotlight() === CHIPS
          ? Promise.resolve(
              PLATFORMS.map(([title, publisher]) => chip(title, { publisher, sort: "follows" })),
            )
          : undefined;
      case SECTIONS.GENRES:
        return this.getTags().then((tags) => {
          const hidden = getSettings().tags;
          return tags
            .filter(({ group, name }) => group === "genre" && !hidden.has(name.toLowerCase()))
            .map(({ name }) => chip(name, { tags: { [toId(name)]: "included" }, sort: "follows" }));
        });
      default:
        return undefined;
    }
  }

  private async sectionCards(
    id: SectionId,
    choice: string | undefined,
    page: number,
    settings: Settings,
  ): Promise<Listing> {
    const list = async (name: ListId): Promise<Listing> => {
      const data = await fetchList(name, name.startsWith("top:") ? { page: page - 1 } : {});
      return { cards: data.items ?? [], hasNext: pagedList(data, page), shown: settings };
    };
    const browse = (params: Params, tags: string[] = []) =>
      this.browse(params, page, settings, { tags });
    switch (id) {
      case SECTIONS.WEEK:
        return list("popular:week");
      case SECTIONS.ADDED:
        return list("top:new");
      case SECTIONS.GENRE:
        return browse({ sort: "follows" }, [GENRE_CHOICES[Number(choice)] ?? ""]);
      case SECTIONS.PLATFORM:
        return browse({ publisher: PLATFORMS[Number(choice)]?.[1], sort: "follows" });
      case SECTIONS.FRESH:
        return browse({ added: 30, sort: "follows" });
      case SECTIONS.LONG:
        return browse({ status: "completed", ch: "100-" });
      case SECTIONS.GEMS:
        return browse({ score: 8, sort: "follows", dir: "asc" });
      case SECTIONS.UPDATED:
        return browse({ updated: 7, sort: "updated" });
      case SECTIONS.SHORT:
        return browse({ status: "completed", ch: "-30", sort: "rating" });
      case SECTIONS.COMPLETED:
        return browse({ status: "completed", sort: "rating" });
      default:
        return { cards: [], hasNext: false, shown: settings };
    }
  }

  // The settings' blocks are asked of the site itself, except for what a search asks for.
  private async browse(
    params: Params,
    page: number,
    settings: Settings,
    {
      tags = [],
      without = [],
      btags = [],
      bwithout = [],
    }: { tags?: string[]; without?: string[]; btags?: string[]; bwithout?: string[] },
  ): Promise<Listing> {
    const asked = new Set(tags.map((tag) => tag.toLowerCase()));
    const blocked = [...settings.tags].filter((tag) => !asked.has(tag));
    const data = await fetchBrowse({
      rating: joined(settings.browse),
      origin: settings.origins.length < TYPE_OPTIONS.length ? joined(settings.origins) : undefined,
      ...params,
      tags: joined(tags),
      without: joined([...blocked, ...without]),
      btags: joined(btags),
      bwithout: joined([...settings.detailed.filter((id) => !btags.includes(id)), ...bwithout]),
      page: page > 1 ? page - 1 : undefined,
    });
    return {
      cards: data.items ?? [],
      hasNext: pagedList(data, page),
      shown: { ...settings, ratings: settings.browse, tags: new Set(blocked) },
    };
  }

  async getSortingOptions(): Promise<SortingOption[]> {
    return SORT_OPTIONS;
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<ToonkotsuSearchForm> {
    const [tags, publishers] = await Promise.all([this.getTags(), this.getPublishers()]);
    return new ToonkotsuSearchForm(query, tags, publishers);
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
    sortingOption?: SortingOption,
  ): Promise<PagedResults<SearchResultItem>> {
    const title = query.title.trim();
    const page = metadata?.page ?? 1;
    const linked = parseMangaIdFromUrl(title);
    if (linked && page === 1) {
      const manga = await this.getMangaDetails(linked);
      return {
        items: [
          {
            mangaId: manga.mangaId,
            title: manga.mangaInfo.primaryTitle,
            imageUrl: manga.mangaInfo.thumbnailUrl,
            contentRating: manga.mangaInfo.contentRating,
          },
        ],
      };
    }

    const settings = getSettings();
    const meta = query.metadata ?? {};
    if (meta.list) {
      const data = await fetchList(
        meta.list,
        meta.list.startsWith("top:") ? { page: page - 1 } : {},
      );
      return {
        items: (await withLatest((data.items ?? []).filter((card) => allows(card, settings)))).map(
          (card) => toSearchResult(card, settings),
        ),
        metadata: pagedList(data, page) ? { page: page + 1 } : undefined,
      };
    }

    // The search's own ratings, types and publisher override the settings for it.
    const types = meta.types?.length ? meta.types : undefined;
    const shown: Settings = {
      ...settings,
      browse: meta.ratings?.length ? meta.ratings : settings.browse,
      origins: types
        ? TYPE_OPTIONS.filter(({ id }) => types.includes(id)).map(({ origin }) => origin)
        : settings.origins,
      publishers: new Set([...settings.publishers].filter((name) => name !== meta.publisher)),
    };
    // Best Match ranks by typed words, so without them a chip's order or the site's stands.
    const picked = sortingOption?.id === "relevance" ? undefined : sortingOption?.id;
    const [sort, direction] = (picked ?? meta.sort ?? (title ? "relevance" : "")).split("-");
    const [, from, to] = /^(\d{4})(?:-(\d{4}))?$/.exec(meta.year ?? "") ?? [];
    const btags = withState(meta.detailed, "included");
    const {
      cards,
      hasNext,
      shown: filtered,
    } = await this.browse(
      {
        q: title || undefined,
        mode: meta.tagMode,
        bweight: btags.length ? meta.weight : undefined,
        bspoil: btags.length && meta.spoilers ? 1 : undefined,
        status: joined(meta.statuses ?? []),
        demographic: joined(meta.demographics ?? []),
        publisher: meta.publisher,
        score: meta.score,
        updated: meta.updated,
        added: meta.added,
        letter: meta.letter,
        by: creatorSlug(meta.author) || undefined,
        year: to ? undefined : from,
        from: to ? from : undefined,
        to,
        ch: meta.chapters,
        sort: sort || undefined,
        dir: direction === "reversed" ? "asc" : undefined,
      },
      page,
      shown,
      {
        tags: withState(meta.tags, "included").map(fromId),
        without: withState(meta.tags, "excluded").map(fromId),
        btags,
        bwithout: withState(meta.detailed, "excluded"),
      },
    );
    return {
      items: (await withLatest(cards.filter((card) => allows(card, filtered)))).map((card) =>
        toSearchResult(card, settings),
      ),
      metadata: hasNext ? { page: page + 1 } : undefined,
    };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const contentId = await this.resolveId(mangaId);
    const [payload, tags, covers] = await Promise.all([
      fetchTitlePayload(contentId),
      this.getTags(),
      fetchCovers(contentId),
    ]);
    return parseMangaDetails(payload, contentId, {
      settings: getSettings(),
      spoilers: getShowSpoilers(),
      tags,
      covers: (covers.covers ?? []).map(({ file }) => file),
    });
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    // Updated in place so the chapters point at the current id, not the previous site's.
    sourceManga.mangaId = await this.resolveId(sourceManga.mangaId);
    return parseChapters(await fetchChapters(sourceManga.mangaId), sourceManga, {
      blocked: blockedGroupKeys(getHiddenGroups()),
      deduplicate: getDeduplicateChapters(),
      hidden: getHiddenUploads(),
    });
  }

  // The chapter list is where the site says how many pages an upload has. A hidden upload is
  // in it only as another's `also`, so its pages are counted from the image host.
  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const id = fromChapterId(chapter.chapterId);
    const [contentId] = id.split("~");
    if (!contentId || contentId === id) {
      throw new Error("This chapter is from Toonkotsu's previous site. Refresh the chapter list.");
    }
    const [{ chapters = [] }, direct] = await Promise.all([
      fetchChapters(contentId),
      needsDirectPages(id),
    ]);
    const count =
      chapters.find((entry) => entry.id === id)?.pages ??
      (await countPages(
        id,
        chapters.find((entry) => entry.also?.includes(id))?.pages ?? 1,
        direct,
      ));
    if (!count) throw new Error("This upload is no longer on Toonkotsu.");
    return {
      id: chapter.chapterId,
      mangaId: chapter.sourceManga.mangaId,
      pages: Array.from({ length: count }, (_, index) => pageUrl(id, index, direct)),
    };
  }
}

export const ToonkotsuCanvas = new ToonkotsuExtension();
