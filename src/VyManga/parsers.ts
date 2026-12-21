/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  ContentRating,
  type Chapter,
  type FeaturedCarouselItem,
  type MangaInfoExtra,
  type SourceManga,
  type Tag,
  type TagSection,
} from "@paperback/types";
import { type Cheerio, type CheerioAPI } from "cheerio";
import { type AnyNode } from "domhandler";

import { formatCount, formatListingSubtitle } from "../utils/listings";
import {
  ADULT_GENRE_NAMES,
  CARD_SELECTOR,
  CHAPTER_SELECTOR,
  DESC_SELECTOR,
  DETAILS_SELECTOR,
  GENRES_KEY,
  GENRE_OPTION_SELECTOR,
  PAGE_SELECTOR,
  SLIDE_SELECTOR,
  STATUS_SELECTOR,
  THUMB_SELECTOR,
  type MangaCard,
  type OptionItem,
} from "./models";

type InfoItem = NonNullable<FeaturedCarouselItem["infoItems"]>[number];

export const getStoredGenres = (): OptionItem[] => {
  const raw = Application.getState(GENRES_KEY) as string | undefined;
  if (raw === undefined) return [];
  try {
    return JSON.parse(raw) as OptionItem[];
  } catch {
    return [];
  }
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const safeDecode = (id: string): string => {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

// A slug is the whole path segment: `sign+`, `cant-hold++` and `define-the-relationship_-l` are
// series of their own, and the last is not `define-the-relationship`. Paperback rejects an id
// with characters outside its set.
export const extractMangaId = (href: string): string | undefined => {
  const slug = /\/manga\/([^/?#]+)/.exec(href)?.[1];
  return slug && /^[a-zA-Z0-9._\-@()[\]%+=&:]+$/.test(slug) ? slug : undefined;
};

const absoluteUrl = (base: string, src: string): string => {
  const s = (src || "").trim();
  if (!s) return "";
  if (s.startsWith("http")) return s;
  if (s.startsWith("//")) return `https:${s}`;
  return s.startsWith("/") ? `${base}${s}` : `${base}/${s}`;
};

const imgAttr = (base: string, img: Cheerio<AnyNode>): string => {
  if (!img || img.length === 0) return "";
  const src =
    img.attr("data-src") ||
    img.attr("data-lazy-src") ||
    img.attr("data-cfsrc") ||
    img.attr("src") ||
    "";
  return absoluteUrl(base, src);
};

const parseCard = ($: CheerioAPI, base: string, element: AnyNode): MangaCard | undefined => {
  const link = $(element);
  const mangaId = extractMangaId(link.attr("href") ?? "");
  const title = Application.decodeHTMLEntities(link.find("h3").first().text().trim());
  const img = link.find("img").first();
  const imageUrl = imgAttr(base, img);
  if (!mangaId || !title || !imageUrl) return undefined;
  // The line under the title reads "Ch. 253".
  const latest = /(\d+(?:\.\d+)?)/.exec(link.find("p").first().text())?.[1];
  return {
    mangaId,
    title,
    imageUrl,
    subtitle: formatListingSubtitle({ chapter: latest }),
    adult: img.hasClass("cover-adult"),
  };
};

export const parseCards = ($: CheerioAPI, base: string, selector = CARD_SELECTOR): MangaCard[] => {
  const cards: MangaCard[] = [];
  const seen = new Set<string>();
  for (const element of $(selector).toArray()) {
    const card = parseCard($, base, element);
    if (card && !seen.has(card.mangaId)) {
      seen.add(card.mangaId);
      cards.push(card);
    }
  }
  return cards;
};

export const parseGenres = ($: CheerioAPI): OptionItem[] => {
  const genres: OptionItem[] = [];
  const seen = new Set<string>();
  for (const element of $(GENRE_OPTION_SELECTOR).toArray()) {
    const chip = $(element);
    const id = chip.attr("data-value")?.trim();
    const name = Application.decodeHTMLEntities(chip.text().replace(/\s+/g, " ").trim());
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    genres.push({ id, value: name });
  }
  genres.sort((a, b) => a.value.localeCompare(b.value));
  return genres;
};

// The site prints "--" where a series has no credits, and repeats a name for each role.
const credits = (names: string[]): string | undefined =>
  [...new Set(names.filter((name) => name && name !== "--"))].join(", ") || undefined;

const isAdultGenre = (name: string) => ADULT_GENRE_NAMES.has(name.trim().toLowerCase());

export const parseMangaDetails = (
  $: CheerioAPI,
  base: string,
  mangaId: string,
  shareUrl: string,
  defaultRating: ContentRating,
): SourceManga => {
  const info = $(DETAILS_SELECTOR).first();
  const primaryTitle = Application.decodeHTMLEntities(
    info.find("h1").first().text().trim() || safeDecode(mangaId),
  );
  const thumbnailUrl = imgAttr(base, info.find(THUMB_SELECTOR).first());
  const synopsis = Application.decodeHTMLEntities($(DESC_SELECTOR).first().text().trim());

  // Authors, Artists and Genres are a definition list of links.
  const rows = new Map<string, Cheerio<AnyNode>>();
  info.find("dt").each((_, dt) => {
    rows.set($(dt).text().trim(), $(dt).next("dd").find("a"));
  });
  const names = (label: string) =>
    (rows.get(label)?.toArray() ?? []).map((link) =>
      Application.decodeHTMLEntities($(link).text().trim()),
    );

  const genreTags: Tag[] = [];
  const seenGenre = new Set<string>();
  for (const link of rows.get("Genres")?.toArray() ?? []) {
    const anchor = $(link);
    const title = Application.decodeHTMLEntities(anchor.text().trim());
    if (!title) continue;
    const id = genreIdFromAnchor(anchor.attr("href") || "", title);
    if (seenGenre.has(id)) continue;
    seenGenre.add(id);
    genreTags.push({ id, title });
  }
  const tagGroups: TagSection[] =
    genreTags.length > 0 ? [{ id: "genres", title: "Genres", tags: genreTags }] : [];

  const isAdult = genreTags.some((tag) => isAdultGenre(tag.title));
  const author = credits(names("Authors"));
  const artist = credits(names("Artists"));

  const status = parseStatus(
    info
      .find(STATUS_SELECTOR)
      .toArray()
      .map((badge) => $(badge).text().trim())
      .find((text) => parseStatus(text) !== "Unknown") ?? "",
  );

  // Under the title: the original title, then "9.06/10 (57 votes)", views and followers.
  const head = info.find(".v2-hero-head");
  const secondaryTitles = head
    .children("p")
    .first()
    .text()
    .split(/\s*;\s*/)
    .map((title) => Application.decodeHTMLEntities(title.trim()))
    .filter((title) => title && title !== primaryTitle);
  const stat = (icon: string) =>
    head.find(`i.${icon}`).first().parent().text().replace(/\s+/g, " ").trim();
  const [, score, votes] = /([\d.]+)\s*\/\s*10\s*\(([\d,]+)/.exec(stat("fa-star")) ?? [];
  const additionalInfo: Record<string, string> = {};
  const views = formatCount(stat("fa-eye"));
  if (views) additionalInfo.Views = views;
  const followers = formatCount(/[\d,.]+/.exec(stat("fa-bookmark"))?.[0]);
  if (followers) additionalInfo.Followers = followers;

  return {
    mangaId,
    mangaInfo: {
      primaryTitle,
      secondaryTitles,
      thumbnailUrl,
      synopsis,
      author,
      artist,
      status,
      contentRating: isAdult ? ContentRating.ADULT : defaultRating,
      // The format is a genre here: Webtoons, Long strip, Manhwa or Manhua.
      isWebtoon: genreTags.some((tag) =>
        /^(?:manhwa|manhua|webtoons?|long strip)$/i.test(tag.title),
      ),
      // A title nobody has voted on shows 0.
      ...(score && votes !== "0" && { rating: Number(score) / 10 }),
      ...(Object.keys(additionalInfo).length && { additionalInfo }),
      tagGroups,
      extras: relatedSections($, base),
      shareUrl,
    },
  };
};

// Both lists are cards in the series page itself; the site prints them under these names.
const relatedSections = ($: CheerioAPI, base: string): MangaInfoExtra[] =>
  [
    { id: "same_author", title: "Same Author/Artist", selector: ".v2-same-author" },
    { id: "recommendations", title: "Recommendations", selector: ".div-recommendations" },
  ].flatMap(({ id, title, selector }) => {
    const items = parseCards($, base, `${selector} ${CARD_SELECTOR}`).map((card) => ({
      id: card.mangaId,
      title: card.title,
      imageUrl: card.imageUrl,
      ...(card.subtitle && { subtitle: card.subtitle }),
    }));
    return items.length ? [{ type: "relation" as const, id, title, items }] : [];
  });

// Paperback rejects ids containing characters outside this set.
const SAFE_ID_REGEX = /[^a-zA-Z0-9._\-@()[\]%?#+=/&:]/g;

const genreIdFromAnchor = (href: string, title: string): string => {
  const cleaned = href.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const last = cleaned.split("/").pop() || "";
  if (/^\d+$/.test(last)) return last;
  const query = href.match(/genre(?:\[\])?=(\d+)/);
  if (query) return query[1];
  return title.toLowerCase().replace(/\s+/g, "-").replace(SAFE_ID_REGEX, "-");
};

const parseStatus = (status: string): string => {
  const s = (status || "").toLowerCase().trim();
  if (!s) return "Unknown";
  if (s.includes("complet") || s.includes("finish")) return "Completed";
  if (s.includes("ongoing") || s.includes("on going") || s.includes("updating")) return "Ongoing";
  if (s.includes("hiatus") || s.includes("pause")) return "Hiatus";
  if (s.includes("cancel") || s.includes("drop")) return "Cancelled";
  return "Unknown";
};

export const parseChapters = ($: CheerioAPI, base: string, sourceManga: SourceManga): Chapter[] => {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const element of $(CHAPTER_SELECTOR).toArray()) {
    const el = $(element);
    const chapterId = absoluteUrl(base, el.attr("href") ?? "");
    if (!chapterId || seen.has(chapterId)) continue;
    seen.add(chapterId);

    const volumeText = el.find(".v2-ch-vol").first().text().trim();
    const name = el.find(".v2-ch-name").first().text().trim();
    // The saved title is the whole label, "Vol.1 Chapter 6", as the site printed it before its
    // redesign: the reader finds a chapter's current link by it.
    const title = Application.decodeHTMLEntities([volumeText, name].filter(Boolean).join(" "));
    if (!title) continue;
    const dateText = el.find(".v2-ch-date").first().text().trim();

    chapters.push({
      chapterId,
      sourceManga,
      title,
      volume: Number(/(\d+(?:\.\d+)?)/.exec(volumeText)?.[1] ?? 0),
      chapNum: parseChapterNumber(name),
      publishDate: dateText ? parseDate(dateText) : undefined,
      langCode: "en",
    });
  }

  return chapters.map((chapter, index) => ({
    ...chapter,
    sortingIndex: chapters.length - index,
  }));
};

const parseChapterNumber = (name: string): number => {
  const m = name.match(/chapter[.\s-]*(\d+(?:\.\d+)?)/i) ?? name.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
};

// The home page's hero slides: Popular Manga, with authors, a summary, the rating and views.
export const parseSlides = (
  $: CheerioAPI,
  base: string,
  defaultRating: ContentRating,
): FeaturedCarouselItem[] => {
  const items: FeaturedCarouselItem[] = [];
  const seen = new Set<string>();
  for (const element of $(SLIDE_SELECTOR).toArray()) {
    const slide = $(element);
    const mangaId = extractMangaId(slide.find("a").first().attr("href") ?? "");
    const title = Application.decodeHTMLEntities(slide.find("p > a").first().text().trim());
    const imageUrl = imgAttr(base, slide.find("img").first());
    if (!mangaId || !title || !imageUrl || seen.has(mangaId)) continue;
    seen.add(mangaId);

    let authors: string | undefined;
    const infoItems: InfoItem[] = [];
    for (const stat of slide.find("li").toArray()) {
      const item = $(stat);
      const text = item.text().replace(/\s+/g, " ").trim();
      if (item.find(".fa-star").length) {
        // "8.57/10 (7,035)"; a title nobody has voted on reads 0.
        const [, score, votes] = /([\d.]+)\s*\/\s*10\s*\(([\d,]+)\)/.exec(text) ?? [];
        if (score && votes !== "0") infoItems.push({ symbol: "star.fill", text: score });
      } else if (item.find(".fa-eye").length) {
        const views = formatCount(text);
        if (views) infoItems.push({ symbol: "eye.fill", text: views });
      } else if (item.find(".fa-user-edit").length) {
        authors = credits(text.split(",").map((name) => name.trim()));
      }
    }
    const genres = slide
      .find("ul + div > span")
      .toArray()
      .map((tag) => $(tag).text().trim());

    items.push({
      type: "featuredCarouselItem",
      mangaId,
      title,
      imageUrl,
      supertitle: authors,
      summary:
        Application.decodeHTMLEntities(slide.find(".v2-desc").first().text().trim()) || undefined,
      infoItems: infoItems.length
        ? (infoItems.slice(0, 2) as FeaturedCarouselItem["infoItems"])
        : undefined,
      contentRating: genres.some(isAdultGenre) ? ContentRating.ADULT : defaultRating,
    });
  }
  return items;
};

export const parseChapterPages = ($: CheerioAPI, base: string): string[] => {
  const pages: string[] = [];
  const seen = new Set<string>();
  for (const element of $(PAGE_SELECTOR).toArray()) {
    const image = imgAttr(base, $(element));
    if (!image || seen.has(image) || /loading\.gif|\/(logo|icon|avatar|banner)/i.test(image)) {
      continue;
    }
    seen.add(image);
    pages.push(image);
  }
  return pages;
};

// Undefined, not "now": a date defaulted to the current time reshuffles the
// chapter list on every refresh.
const parseDate = (text: string): Date | undefined => {
  const trimmed = (text || "").trim();
  if (!trimmed) return undefined;

  const abs = trimmed.match(/([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (abs) {
    const month = MONTHS[abs[1].toLowerCase()];
    if (month !== undefined) {
      return new Date(Date.UTC(parseInt(abs[3], 10), month, parseInt(abs[2], 10)));
    }
  }

  const rel = trimmed.toLowerCase().match(/(\d+)\s*(second|min|hour|day|week|month|year)/);
  if (rel) {
    const amount = parseInt(rel[1], 10);
    const now = Date.now();
    const unit = rel[2];
    const ms =
      unit === "second"
        ? 1000
        : unit === "min"
          ? 60_000
          : unit === "hour"
            ? 3_600_000
            : unit === "day"
              ? 86_400_000
              : unit === "week"
                ? 604_800_000
                : unit === "month"
                  ? 2_592_000_000
                  : 31_536_000_000;
    return new Date(now - amount * ms);
  }

  const direct = new Date(trimmed);
  return isNaN(direct.getTime()) ? undefined : direct;
};
