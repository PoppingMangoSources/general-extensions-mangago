/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  ContentRating,
  type Chapter,
  type ChapterDetails,
  type DiscoverSectionItem,
  type SearchResultItem,
  type SourceManga,
  type Tag,
} from "@paperback/types";
import * as cheerio from "cheerio";

import { formatCount, formatListingSubtitle } from "../utils/listings";
import {
  DOMAIN,
  PAID_CHAPTER_SUFFIX,
  TRENDING_RANGES,
  type BrowseSeries,
  type ComicSeriesLd,
  type ListedNovel,
  type SearchMetadata,
  type SiteChapter,
  type TopPicks,
  type TrendingRange,
} from "./models";

// Paperback rejects ids containing characters outside this set.
const SAFE_ID_REGEX = /[^a-zA-Z0-9._\-@()[\]%?#+=/&:]/g;

const sanitizeId = (value: string): string =>
  value.toLowerCase().replace(SAFE_ID_REGEX, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");

const stripHtml = (html: string): string =>
  Application.decodeHTMLEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " "),
  ).trim();

// Descriptions sometimes end with "#tag" hashtags behind a label word
// ("Tags:", "Keywords:", ...); strip both from the prose.
const cleanDescription = (raw: string): string => {
  const text = raw.includes("#")
    ? raw
        .slice(0, raw.indexOf("#"))
        .replace(/[\w\s]+:?\s*$/, "")
        .trim()
    : raw;
  return stripHtml(text);
};

const statusLabel = (status?: string | null): string | undefined => {
  if (!status) return undefined;
  return status === "Canceled" || status === "Dropped" ? "Cancelled" : status;
};

// The site serves covers through its resizer, which takes the original's address.
const originalImage = (src: string | undefined): string => {
  const resized = /^\/_next\/image\?url=([^&]+)/.exec(src ?? "")?.[1];
  const original = resized ? decodeURIComponent(resized) : (src ?? "");
  return original.startsWith("/") ? `${DOMAIN}${original}` : original;
};

const parseNumber = (name: string | null | undefined): number | undefined => {
  const match = /\d+(?:\.\d+)?/.exec(name ?? "");
  return match ? parseFloat(match[0]) : undefined;
};

// The page as served holds everything here: the schema.org block, the synopsis and the info list.
export const parseMangaDetails = (html: string, mangaId: string): SourceManga => {
  const $ = cheerio.load(html);
  const series = $('script[type="application/ld+json"]')
    .toArray()
    .flatMap((element): ComicSeriesLd[] => {
      try {
        const value = JSON.parse($(element).text()) as ComicSeriesLd;
        // A novel is a Book.
        return ["ComicSeries", "Book"].includes(value?.["@type"] ?? "") ? [value] : [];
      } catch {
        // Another block that is not JSON; the series block is searched for.
        return [];
      }
    })[0];
  const synopsisElement = $('[id^="series-synopsis"]').first();
  const paragraphs = synopsisElement
    .find("p")
    .toArray()
    .map((element) => $(element).text().trim());
  const synopsis = paragraphs.length ? paragraphs.join("\n\n") : synopsisElement.text().trim();

  // The schema.org block leaves out the +18 genre the page shows.
  const adult = $('a[href*="?tags="]')
    .toArray()
    .some((element) => $(element).text().trim() === "+18");
  const tagTitles = [
    ...(adult ? ["Adult"] : []),
    ...(series?.genre ?? []).filter((genre) => genre !== "+18"),
  ];
  const seen = new Set<string>();
  const tags: Tag[] = tagTitles.flatMap((title) => {
    const id = sanitizeId(title);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, title }];
  });
  const status = $("dl dt")
    .filter((_, element) => $(element).text().trim() === "Status")
    .first()
    .next()
    .text()
    .trim();

  const isNovel = series?.["@type"] === "Book";

  return {
    mangaId,
    mangaInfo: {
      primaryTitle: Application.decodeHTMLEntities(series?.name || mangaId),
      secondaryTitles: [series?.alternateName ?? []]
        .flat()
        .map((name) => Application.decodeHTMLEntities(name)),
      thumbnailUrl: series?.image ?? "",
      synopsis: cleanDescription(synopsis || series?.description || ""),
      author: series?.author?.name ? Application.decodeHTMLEntities(series.author.name) : undefined,
      status: statusLabel(status),
      contentRating: ContentRating.ADULT,
      contentType: isNovel ? "novel" : "comic",
      // Every comic on the site is a manhwa.
      isWebtoon: !isNovel,
      tagGroups: tags.length > 0 ? [{ id: "genres", title: "Genres", tags }] : undefined,
      shareUrl: `${DOMAIN}/comic/${mangaId}`,
    },
  };
};

const chapterTitle = (chapter: SiteChapter): string => {
  const title =
    chapter.chapter_title?.trim() ||
    chapter.chapter_name.replace(/^(?:chapter\s+)?\d+(?:\.\d+)?(?:\s*[-:]\s*)?/i, "").trim();
  return chapter.price > 0 ? `${title} (LOCKED)`.trim() : title;
};

export const parseChapters = (
  chapters: SiteChapter[],
  sourceManga: SourceManga,
  showPaidChapters: boolean,
): Chapter[] =>
  chapters
    .filter((chapter) => showPaidChapters || chapter.price === 0)
    .map((chapter) => ({
      chapterId: `${chapter.chapter_slug}${chapter.price > 0 ? PAID_CHAPTER_SUFFIX : ""}`,
      sourceManga,
      langCode: "en",
      chapNum: parseNumber(chapter.chapter_name) ?? 0,
      title: chapterTitle(chapter),
      volume: 0,
      publishDate: new Date(chapter.created_at),
    }));

// A novel's text is in the page as served; a comic's page has none. The reader takes it as XHTML.
export const parseNovelChapter = (html: string, chapter: Chapter): ChapterDetails | undefined => {
  const prose = cheerio.load(html)("article.novel-prose").first();
  prose.find("script, style, iframe, form").remove();
  if (!prose.text().trim()) return undefined;
  return {
    type: "html",
    id: chapter.chapterId,
    mangaId: chapter.sourceManga.mangaId,
    html: `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${cheerio.load(prose.html() ?? "", null, false).html({ xml: true })}</body></html>`,
  };
};

// The page's app is sent its data in scripts, as pieces of one text.
const readAppData = (html: string): string =>
  [...html.matchAll(/<script[^>]*>self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)]
    .map((match) => (JSON.parse(match[1]) as unknown[])[1])
    .filter((piece) => typeof piece === "string")
    .join("");

// The signed token a comic's page hands its reader to ask for the images with.
export const parseReaderToken = (html: string): string | undefined =>
  /"token":"([^"]+)"/.exec(readAppData(html))?.[1];

// The JSON value that opens at the marker's first bracket.
const sliceValue = <T>(data: string, marker: RegExp): T | undefined => {
  const at = data.search(marker);
  if (at < 0) return undefined;
  const start = at + data.slice(at).search(/[[{]/);
  let depth = 0;
  let inString = false;
  for (let index = start; index < data.length; index++) {
    const char = data[index];
    if (inString) {
      if (char === "\\") index++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "[" || char === "{") depth++;
    else if ((char === "]" || char === "}") && --depth === 0) {
      return JSON.parse(data.slice(start, index + 1)) as T;
    }
  }
  return undefined;
};

// Ratings sit apart from the rows they belong to, in one list by slug for each home section.
export const parseRatings = (html: string): Record<string, number | undefined> => {
  const data = readAppData(html);
  const lists = [...data.matchAll(/"details":\{"/g)].map(
    ({ index }) =>
      sliceValue<Record<string, { rating?: number | null }>>(data.slice(index), /"details":/) ?? {},
  );
  return Object.fromEntries(
    lists
      .flatMap((list) => Object.entries(list))
      .flatMap(([slug, { rating }]) => (rating ? [[slug, Number(rating.toFixed(1))]] : [])),
  ) as Record<string, number | undefined>;
};

const SERIES_LIST_REGEX = /\[\{"title":"(?:[^"\\]|\\.)*","series_slug":/;

export const parseCatalog = (html: string): BrowseSeries[] | undefined =>
  sliceValue(readAppData(html), SERIES_LIST_REGEX);

export const parseNovels = (html: string): BrowseSeries[] =>
  (sliceValue<ListedNovel[]>(readAppData(html), SERIES_LIST_REGEX) ?? []).map((novel) => ({
    ...novel,
    latest: { name: novel.Chapter[0]?.chapter_name },
    update_chapter: novel.Chapter[0]?.created_at,
  }));

const time = (value: string | null | undefined): number => {
  const parsed = new Date(value ?? "").getTime();
  return isNaN(parsed) ? 0 : parsed;
};

export const sortSeries = (series: BrowseSeries[], sort: string | undefined): BrowseSeries[] =>
  [...series].sort((a, b) => {
    switch (sort) {
      case "updated":
        return time(b.update_chapter) - time(a.update_chapter);
      case "created":
        return time(b.created_at) - time(a.created_at);
      case "title":
        return a.title.trim().localeCompare(b.title.trim());
      default:
        return (b.total_views ?? 0) - (a.total_views ?? 0);
    }
  });

// Novels sit among the comics in search, and only they need telling apart.
const novelLabel = (series: BrowseSeries): string | undefined =>
  series.series_type === "Novel" ? "Novel" : undefined;

export const toCarouselItem = (series: BrowseSeries, rating?: number): DiscoverSectionItem => ({
  type: "simpleCarouselItem",
  mangaId: series.series_slug,
  title: series.title.trim(),
  imageUrl: series.thumbnail ?? "",
  subtitle: formatListingSubtitle({
    chapter: parseNumber(series.latest?.name),
    type: novelLabel(series),
    rating,
  }),
  contentRating: ContentRating.ADULT,
});

// The site renames some fields with every update; a trending entry's title and slug are found by
// their values among the fields it leaves alone.
const UNRENAMED_FIELDS = new Set([
  "id",
  "thumbnail",
  "badge",
  "series_type",
  "day_views",
  "week_views",
  "month_views",
]);
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const toHomeEntries = (
  value: unknown,
): { slug: string; title: string; fields: Record<string, unknown> }[] =>
  (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const fields = entry as Record<string, unknown>;
    const strings = Object.entries(fields).flatMap(([key, field]) =>
      !UNRENAMED_FIELDS.has(key) && typeof field === "string" && field.trim() ? [field.trim()] : [],
    );
    const slug =
      typeof fields.series_slug === "string"
        ? fields.series_slug
        : strings.find((field) => SLUG_REGEX.test(field));
    const title =
      typeof fields.title === "string"
        ? fields.title
        : strings.find((field) => field !== slug && !/^https?:\/\//i.test(field));
    return slug && title ? [{ slug, title: Application.decodeHTMLEntities(title), fields }] : [];
  });

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const SERIES_LINK = 'a:is([href^="/comic/"], [href^="/novel/"])';

// The site's hero carousel, less its adverts. The catalog adds the views the slides leave out.
export const parseFeatured = (html: string, directory: BrowseSeries[]): DiscoverSectionItem[] => {
  const $ = cheerio.load(html);
  return $(`section[aria-label="Featured series"] .swiper-slide ${SERIES_LINK}`)
    .toArray()
    .map((link) => {
      const mangaId = ($(link).attr("href") ?? "").split("/")[2];
      const image = $(link).find("img").first();
      const views = formatCount(
        directory.find((series) => series.series_slug === mangaId)?.total_views,
      );
      return {
        type: "featuredCarouselItem",
        mangaId,
        title: image.attr("alt") ?? mangaId,
        imageUrl: originalImage(image.attr("src")),
        infoItems: views ? [{ symbol: "eye.fill", text: views }] : undefined,
        contentRating: ContentRating.ADULT,
      };
    });
};

// The homepage's Latest updates cards list each series' newest chapters, newest first. A card opens
// its newest free chapter, and a series with only paid chapters there is left out.
export const parseLatestUpdates = (html: string): DiscoverSectionItem[] => {
  const $ = cheerio.load(html);
  const section = $("section")
    .filter((_, element) => /latest updates/i.test($(element).find("h2").first().text()))
    .first();
  return section
    .find(`h3 ${SERIES_LINK}`)
    .toArray()
    .flatMap((link): DiscoverSectionItem[] => {
      const card = $(link).closest("article");
      const mangaId = ($(link).attr("href") ?? "").split("/")[2];
      const row = card
        .find("a:has(time)")
        .toArray()
        .find((element) => !/^, premium\b/.test($(element).children().last().text()));
      const chapterId = row ? ($(row).attr("href") ?? "").split("/")[3] : undefined;
      if (!mangaId || !row || !chapterId) return [];
      const date = new Date($(row).find("time").attr("datetime") ?? "");
      return [
        {
          type: "chapterUpdatesCarouselItem",
          mangaId,
          chapterId,
          title: Application.decodeHTMLEntities($(link).text().trim()),
          subtitle: formatListingSubtitle({
            chapter: parseNumber($(row).children().first().text()),
          }),
          imageUrl: originalImage(card.find("img").first().attr("src")),
          publishDate: isNaN(date.getTime()) ? undefined : date,
          contentRating: ContentRating.ADULT,
        },
      ];
    });
};

// A home row the site lays out as cards: One Shot and Staff Picks.
export const parseHomeRow = (html: string, headingId: string): DiscoverSectionItem[] => {
  const $ = cheerio.load(html);
  return $(`section[aria-labelledby="${headingId}"] [role="listitem"] ${SERIES_LINK}`)
    .toArray()
    .map((link) => {
      const card = $(link);
      return {
        type: "simpleCarouselItem",
        mangaId: (card.attr("href") ?? "").split("/")[2],
        title: card.find("h3").text().trim(),
        imageUrl: originalImage(card.find("img").first().attr("src")),
        subtitle: formatListingSubtitle({
          chapterCount: parseNumber(card.find('[title="Chapters"]').text()),
          rating: parseNumber(card.find('[title="Rating out of 5"]').text()),
        }),
        contentRating: ContentRating.ADULT,
      };
    });
};

const parseTopPicks = (html: string): TopPicks => {
  const data = readAppData(html);
  return {
    cards: sliceValue(data, /"cards":\[\{"href":/) ?? [],
    shelves: sliceValue(data, /"shelves":\[\{"key":/) ?? [],
  };
};

export const parseTopPicksSections = (html: string): DiscoverSectionItem[] =>
  parseTopPicks(html).shelves.map(({ key, label }) => ({
    type: "genresCarouselItem",
    name: label,
    searchQuery: { title: "", metadata: { topPicks: key } satisfies SearchMetadata },
  }));

export const parseTopPicksShelf = (html: string, key: string): SearchResultItem[] => {
  const { cards, shelves } = parseTopPicks(html);
  return (shelves.find((shelf) => shelf.key === key)?.picks ?? []).map((pick) => ({
    mangaId: cards[pick].href.split("/")[2],
    title: cards[pick].title,
    imageUrl: cards[pick].cover,
    subtitle: formatListingSubtitle({ views: cards[pick].views }),
    contentRating: ContentRating.ADULT,
  }));
};

export const toTrendingSections = (): DiscoverSectionItem[] =>
  TRENDING_RANGES.map((range) => ({
    type: "genresCarouselItem",
    name: range.title,
    searchQuery: { title: "", metadata: { trending: range.id } satisfies SearchMetadata },
  }));

export const parseTrending = (html: string, range: TrendingRange): SearchResultItem[] => {
  const list = TRENDING_RANGES.find(({ id }) => id === range)?.list ?? "";
  const lists = sliceValue<Record<string, unknown>>(readAppData(html), /\{"dayRes":/);
  const ratings = parseRatings(html);
  return toHomeEntries(lists?.[list]).map(({ slug, title, fields }) => {
    const views = fields[`${range}_views`];
    return {
      mangaId: slug,
      title,
      imageUrl: text(fields.thumbnail) ?? "",
      subtitle: [
        formatListingSubtitle({ rating: ratings[slug] }),
        formatListingSubtitle({ views: typeof views === "number" ? views : undefined }),
      ]
        .filter(Boolean)
        .join(" • "),
      contentRating: ContentRating.ADULT,
    };
  });
};

export const toSearchResultItem = (series: BrowseSeries): SearchResultItem => ({
  mangaId: series.series_slug,
  title: series.title.trim(),
  imageUrl: series.thumbnail ?? "",
  subtitle: formatListingSubtitle({
    chapter: parseNumber(series.latest?.name),
    type: novelLabel(series),
    views: series.total_views || undefined,
  }),
  contentRating: ContentRating.ADULT,
});
