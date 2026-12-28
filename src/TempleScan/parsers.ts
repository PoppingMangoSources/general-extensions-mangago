/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  ContentRating,
  type Chapter,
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
  type SearchMetadata,
  type SiteChapter,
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
        return value?.["@type"] === "ComicSeries" ? [value] : [];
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
  const adult = $('a[href^="/comics?tags="]')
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
      // The site publishes only manhwa.
      isWebtoon: true,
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
      default:
        return (b.total_views ?? 0) - (a.total_views ?? 0);
    }
  });

export const toCarouselItem = (series: BrowseSeries): DiscoverSectionItem => ({
  type: "simpleCarouselItem",
  mangaId: series.series_slug,
  title: series.title.trim(),
  imageUrl: series.thumbnail ?? "",
  subtitle: formatListingSubtitle({ chapter: parseNumber(series.latest?.name) }),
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

// The site's hero carousel, less its adverts. The catalog adds the views the slides leave out.
export const parseFeatured = (html: string, directory: BrowseSeries[]): DiscoverSectionItem[] => {
  const $ = cheerio.load(html);
  return $('section[aria-label="Featured series"] .swiper-slide a[href^="/comic/"]')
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
    .find('h3 a[href^="/comic/"]')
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

export const toTrendingSections = (): DiscoverSectionItem[] =>
  TRENDING_RANGES.map((range) => ({
    type: "genresCarouselItem",
    name: range.title,
    searchQuery: { title: "", metadata: { trending: range.id } satisfies SearchMetadata },
  }));

export const toTrendingItems = (value: unknown, range: TrendingRange): SearchResultItem[] => {
  const list = TRENDING_RANGES.find(({ id }) => id === range)?.list ?? "";
  const lists = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return toHomeEntries(lists[list]).map(({ slug, title, fields }, index) => {
    const views = fields[`${range}_views`];
    return {
      mangaId: slug,
      title,
      imageUrl: text(fields.thumbnail) ?? "",
      subtitle: [`#${index + 1}`, typeof views === "number" ? `${formatCount(views)} views` : ""]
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
    views: series.total_views || undefined,
  }),
  contentRating: ContentRating.ADULT,
});
