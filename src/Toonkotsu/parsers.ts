/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  ContentRating,
  type Chapter,
  type DiscoverSectionItem,
  type MangaInfoExtra,
  type SearchResultItem,
  type SourceManga,
  type Tag,
  type TagSection,
} from "@paperback/types";
import type { CheerioAPI } from "cheerio";

import { formatCount, formatListingSubtitle } from "../utils/listings";
import {
  BASE_URL,
  IMAGE_URL,
  STATUS_OPTIONS,
  TAG_GROUPS,
  TYPE_OPTIONS,
  type Card,
  type ChapterEntry,
  type ChaptersResponse,
  type DetailedTag,
  type Editions,
  type LatestChapter,
  type Settings,
  type SiteTag,
} from "./models";

// Tag, publisher and group names carry characters the app rejects in ids, so an id is the encoded name.
export const toId = (name: string): string =>
  encodeURIComponent(name).replace(
    /[!'*~]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export const fromId = (id: string): string => {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

// The previous site's ids, which the site still redirects to the title's current page.
export const OLD_ID_REGEX = /^[a-z][0-9a-z]{4}$/;

// Chapter ids join their parts with `~`, which the app does not accept in an id.
export const toChapterId = (id: string) => id.replaceAll("~", ":");
export const fromChapterId = (id: string) => id.replaceAll(":", "~");

// The site finds a creator by slug, keeping only letters and digits within each word.
export const creatorSlug = (name = "") =>
  name
    .split(/[\s-]+/)
    .map((word) => word.replace(/[^0-9a-z]/gi, "").toLowerCase())
    .filter(Boolean)
    .join("-");

export const parseMangaIdFromUrl = (text: string) =>
  /toonkotsu\.com\/(?:manga|read|title)\/([0-9a-z]+)/i.exec(text)?.[1]?.toLowerCase();

// The site reads any original language it does not name as a comic.
const originOf = (card: Card) =>
  ["ja", "ko", "zh"].find((origin) => card.originalLanguage?.startsWith(origin)) ?? "en";

const typeOf = (card: Card) =>
  TYPE_OPTIONS.find(({ origin }) => origin === originOf(card))?.title ?? "";

// Cards flag erotica and pornographic titles alike as adult.
export const allows = (card: Card, settings: Settings): boolean =>
  (card.adult
    ? settings.ratings.includes("erotica") || settings.ratings.includes("pornographic")
    : settings.ratings.includes(card.suggestive ? "suggestive" : "safe")) &&
  settings.origins.includes(originOf(card)) &&
  !(card.tagNames ?? []).some((tag) => settings.tags.has(tag.toLowerCase())) &&
  !(card.publisher && settings.publishers.has(card.publisher));

const contentRatingOf = (card: Card) =>
  card.adult
    ? ContentRating.ADULT
    : card.suggestive
      ? ContentRating.MATURE
      : ContentRating.EVERYONE;

// Covers are bare file names; an edition the reader did not choose stands in for a missing one.
const coverUrl = (card: Card, settings: Settings, editions = card.editions) => {
  const english = editions?.e ? `ed-e-${editions.e}.webp` : undefined;
  const original = editions?.o ? `ed-o-${editions.o}.webp` : undefined;
  const file = (settings.original ? (original ?? english) : (english ?? original)) ?? card.cover;
  return file ? `${IMAGE_URL}/api/cover/${card.id}/${file}?s=512` : `${BASE_URL}/icon.png`;
};

const titleOf = (card: Card, settings: Settings) =>
  (settings.native && card.native?.trim()) || card.title;

const chapterNumber = (label?: string | null) => /\d+(?:\.\d+)?/.exec(label ?? "")?.[0];

const subtitleOf = (card: Card) =>
  formatListingSubtitle({
    chapter: chapterNumber(card.latest?.label),
    chapterCount: card.latest ? undefined : card.chapters,
    rating: card.rating ? card.rating.toFixed(1) : undefined,
  });

export const toCarouselItem = (
  card: Card,
  settings: Settings,
  type: "simpleCarouselItem" | "prominentCarouselItem",
): DiscoverSectionItem => ({
  type,
  mangaId: card.id,
  title: titleOf(card, settings),
  imageUrl: coverUrl(card, settings),
  subtitle: subtitleOf(card),
  contentRating: contentRatingOf(card),
});

// Only the rankings say which of a title's tags are genres.
export const toFeaturedItem = (
  card: Card,
  settings: Settings,
  genres: Set<string>,
  rank?: number,
): DiscoverSectionItem => {
  const reads = formatCount(card.follows ?? undefined);
  const [first, second] = [
    ...(card.rating ? [{ symbol: "star.fill", text: card.rating.toFixed(1) }] : []),
    ...(reads ? [{ symbol: "eye.fill", text: reads }] : []),
  ];
  const summary = (card.genres ?? (card.tagNames ?? []).filter((tag) => genres.has(tag)))
    .slice(0, 3)
    .join(" • ");
  const supertitle = [rank ? `#${rank}` : "", typeOf(card)].filter(Boolean).join(" • ");
  return {
    type: "featuredCarouselItem",
    mangaId: card.id,
    title: titleOf(card, settings),
    imageUrl: coverUrl(card, settings),
    ...(supertitle && { supertitle }),
    ...(summary && { summary }),
    ...(first && { infoItems: second ? [first, second] : [first] }),
    contentRating: contentRatingOf(card),
  };
};

export const toChapterUpdateItem = (
  card: Card,
  settings: Settings,
  chapter: LatestChapter,
): DiscoverSectionItem => ({
  type: "chapterUpdatesCarouselItem",
  mangaId: card.id,
  chapterId: toChapterId(chapter.id),
  title: titleOf(card, settings),
  imageUrl: coverUrl(card, settings),
  ...(chapter.label && { subtitle: chapter.label }),
  ...(chapter.date && { publishDate: new Date(chapter.date) }),
  contentRating: contentRatingOf(card),
});

export const toSearchResult = (card: Card, settings: Settings): SearchResultItem => ({
  mangaId: card.id,
  title: titleOf(card, settings),
  imageUrl: coverUrl(card, settings),
  subtitle: subtitleOf(card),
  contentRating: contentRatingOf(card),
});

// The payload's JSON rows, one `id:json` per line. A text row, `id:T<hex>,…`, is that many UTF-8
// bytes with no newline after it, so the row that follows starts on the same line.
export const parseFlight = (payload: string): unknown[] => {
  const rows: unknown[] = [];
  let at = 0;
  while (at < payload.length) {
    const colon = payload.indexOf(":", at);
    if (colon < 0) break;
    if (payload[colon + 1] === "T") {
      const comma = payload.indexOf(",", colon);
      let left = Number.parseInt(payload.slice(colon + 2, comma), 16);
      at = comma + 1;
      while (left > 0 && at < payload.length) {
        const code = payload.codePointAt(at) ?? 0;
        left -= code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        at += code < 0x10000 ? 1 : 2;
      }
      continue;
    }
    const newline = payload.indexOf("\n", colon);
    const end = newline < 0 ? payload.length : newline;
    try {
      // A missing value is written as `$undefined`, which would read as a set flag.
      rows.push(
        JSON.parse(payload.slice(colon + 1, end), (_, value: unknown) =>
          value === "$undefined" ? undefined : value,
        ),
      );
    } catch {
      // A hint row, such as `:HL[…]`.
    }
    at = end + 1;
  }
  return rows;
};

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const findAll = (rows: unknown[], matches: (node: Node) => boolean): Node[] => {
  const found: Node[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isNode(value)) {
      if (matches(value)) found.push(value);
      Object.values(value).forEach(visit);
    }
  };
  rows.forEach(visit);
  return found;
};

// Elements are `["$", type, key, props]`, and `$`-strings point elsewhere in the payload.
const textOf = (value: unknown): string => {
  if (typeof value === "string") return value.startsWith("$") ? "" : value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return value[0] === "$"
      ? textOf((value[3] as Node | undefined)?.children)
      : value.map(textOf).join("");
  }
  return isNode(value) ? textOf(value.children) : "";
};

const elements = (value: unknown, type: string): Node[] => {
  const found: Node[] = [];
  const visit = (node: unknown): void => {
    if (!Array.isArray(node)) {
      if (isNode(node)) Object.values(node).forEach(visit);
      return;
    }
    if (node[0] === "$" && node[1] === type && isNode(node[3])) found.push(node[3]);
    node.forEach(visit);
  };
  visit(value);
  return found;
};

// The details list, keyed by its terms. A term appears twice, and only the first is whole.
const detailRows = (rows: unknown[]) => {
  const result = new Map<string, string>();
  for (const row of rows) {
    const values = elements(row, "dd").map(textOf);
    elements(row, "dt").forEach((term, index) => {
      const key = textOf(term);
      const value = values[index]?.trim();
      if (key && value && !result.has(key)) result.set(key, value);
    });
  }
  return result;
};

const DETAIL_ROWS = [
  "First published",
  "In its country",
  "Original publisher",
  "English publisher",
  "Magazine",
  "Adapted from",
];

const titleCase = (text: string) => text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

// The site's rule for showing a rated tag, where 1 is suggestive and 2 is adult.
export const showsRated = (rated: number, ratings: string[]) =>
  (rated < 2 || ratings.includes("erotica") || ratings.includes("pornographic")) &&
  (rated < 1 || ratings.includes("suggestive"));

export const parseDetailedTags = ($: CheerioAPI): DetailedTag[] =>
  $("[data-baka-link]")
    .toArray()
    .map((chip) => ({
      id: $(chip).attr("data-baka-link") ?? "",
      rated: Number($(chip).attr("data-rated") ?? 0),
      title: $(chip).find(".tag-name").text().trim(),
    }))
    .filter((tag) => tag.id && tag.title);

export interface DetailsOptions {
  settings: Settings;
  spoilers: boolean;
  tags: SiteTag[];
  covers: string[];
}

export const parseMangaDetails = (
  payload: string,
  contentId: string,
  { settings, spoilers, tags, covers }: DetailsOptions,
): SourceManga => {
  const rows = parseFlight(payload);
  const find = (matches: (node: Node) => boolean) => findAll(rows, matches)[0];
  // Only the title's own card carries its credits. A missing title is a 200 error page.
  const card = findAll(rows, (node) => node.id === contentId).find(
    (node): node is Node & Card => Array.isArray(node.authors) && typeof node.title === "string",
  );
  if (!card) throw new Error("Toonkotsu did not return this title.");
  // The title's state appears more than once, and only one copy carries its rank.
  const states = findAll(
    rows,
    (node) => node.id === contentId && typeof node.contentRating === "string",
  );
  const state = states.find((node) => isNode(node.rank)) ?? states[0];
  const editions = find((node) => node.mangaId === contentId && isNode(node.editions))?.editions as
    | Editions
    | undefined;
  const synopsis = find((node) => Object.keys(node).length === 1 && typeof node.text === "string")
    ?.text as string | undefined;
  const detailed = (find(
    (node) => Array.isArray(node.tags) && isNode(node.tags[0]) && "spoiler" in node.tags[0],
  )?.tags ?? []) as { name: string; spoiler?: boolean; rated?: number }[];
  const labelled = (label: string) => find((node) => node["aria-label"] === label);

  const title = titleOf(card, settings);
  // Each name is the last of its row's spans, after the one holding its language's flag.
  const names = elements(labelled("Also known as"), "li").map((item) => {
    const spans = elements(item, "span");
    return textOf(spans[spans.length - 1]?.children);
  });
  const secondaryTitles = [
    ...new Set([card.title, card.native, card.altTitle, ...names].map((name) => name?.trim())),
  ].filter((name): name is string => Boolean(name) && name !== title);

  const rated = typeof state?.contentRating === "string" ? state.contentRating : "";
  const contentRating =
    rated === "erotica" || rated === "pornographic"
      ? ContentRating.ADULT
      : rated === "suggestive"
        ? ContentRating.MATURE
        : rated
          ? ContentRating.EVERYONE
          : contentRatingOf(card);

  const additionalInfo: Record<string, string> = {};
  const rank = (state?.rank as { place?: number } | undefined)?.place;
  if (rank) additionalInfo["Rank"] = `#${rank}`;
  const reads = formatCount(card.follows ?? undefined);
  if (reads) additionalInfo["Reads"] = reads;
  if (card.year) additionalInfo["Year"] = String(card.year);
  if (card.demographic && card.demographic !== "none") {
    additionalInfo["Demographic"] = titleCase(card.demographic);
  }
  const facts = detailRows(rows);
  for (const term of DETAIL_ROWS) {
    const value = facts.get(term);
    if (value) additionalInfo[titleCase(term)] = value;
  }

  const groupOf = new Map(tags.map((tag) => [tag.name.toLowerCase(), tag.group]));
  const toTag = (name: string): Tag => ({ id: toId(name), title: name });
  const tagGroups: TagSection[] = TAG_GROUPS.map(({ id, title: groupTitle }) => ({
    id,
    title: groupTitle,
    // The site lists a tag that belongs to two of its groups twice.
    tags: [...new Map((card.tagNames ?? []).map((tag) => [tag.toLowerCase(), tag])).values()]
      .filter((tag) => (groupOf.get(tag.toLowerCase()) ?? "theme") === id)
      .map(toTag),
  }));
  tagGroups.push({
    id: "detailed",
    title: "Detailed Tags",
    tags: detailed
      .filter((tag) => (spoilers || !tag.spoiler) && showsRated(tag.rated ?? 0, settings.ratings))
      .map(({ name }) => toTag(name)),
  });

  const staff = elements(labelled("Staff"), "li").flatMap((item) => {
    const spans = elements(item, "span").map((span) => textOf(span.children));
    const link = elements(item, "a")[0];
    const name = textOf(link?.children) || spans[0] || "";
    const role = spans[spans.length - 1];
    const portrait = elements(item, "img")[0]?.src;
    const href = typeof link?.href === "string" ? link.href : "";
    const slug = /\/author\/([0-9a-z-]+)/.exec(href)?.[1];
    return name
      ? [
          {
            // Whichever of id and name the app fills in, the search reads the same creator.
            id: slug ?? creatorSlug(name),
            staff: {
              title: name,
              imageUrl: typeof portrait === "string" ? `${IMAGE_URL}${portrait}` : "",
              ...(role && role !== name && { subtitle: role }),
            },
          },
        ]
      : [];
  });
  // The staff section's id names the search field a tapped name fills in.
  const extras: MangaInfoExtra[] = staff.length
    ? [{ type: "staff", id: "author", title: "Staff", items: staff }]
    : [];

  const related = find((node) => Array.isArray(node.groups) && "collections" in node);
  for (const group of (related?.groups ?? []) as {
    key?: string;
    label?: string;
    items?: { manga?: Card; relation?: string }[];
  }[]) {
    const items = (group.items ?? []).flatMap(({ manga, relation }) =>
      manga?.id && allows(manga, settings)
        ? [
            {
              id: manga.id,
              title: titleOf(manga, settings),
              imageUrl: coverUrl(manga, settings),
              ...(relation && { subtitle: titleCase(relation.replaceAll("_", " ")) }),
            },
          ]
        : [],
    );
    if (items.length) {
      extras.push({
        type: "relation",
        id: toId(group.key ?? group.label ?? String(extras.length)),
        title: group.label ?? "Similar Titles",
        items,
      });
    }
  }

  const origin = originOf(card);
  const thumbnailUrl = coverUrl(card, settings, editions ?? card.editions);
  return {
    mangaId: contentId,
    mangaInfo: {
      primaryTitle: title,
      secondaryTitles,
      thumbnailUrl,
      synopsis: synopsis?.trim() ?? "",
      contentRating,
      status:
        STATUS_OPTIONS.find(({ id }) => id === card.status)?.title ?? card.status ?? undefined,
      author: (card.authors ?? []).join(", "),
      artist: (card.artists ?? []).join(", "),
      ...(card.rating && { rating: card.rating / 10 }),
      // The site's type is the original language: Manhwa and Manhua read as long strips.
      isWebtoon: origin === "ko" || origin === "zh",
      tagGroups: tagGroups.filter(({ tags: groupTags }) => groupTags.length),
      additionalInfo,
      artworkUrls: covers.map((file) => `${IMAGE_URL}/api/cover/${contentId}/${file}?s=512`),
      extras,
      shareUrl: `${BASE_URL}/manga/${contentId}`,
    },
  };
};

// Without its official mark, a group's name is what the site's block list matches.
const groupKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s*\(official\)$/, "")
    .trim();

export const blockedGroupKeys = (names: string[]) => new Set(names.map(groupKey).filter(Boolean));

// An official release is marked with a check, not the site's "(Official)".
export const creditOf = (entry: ChapterEntry) =>
  (entry.groups ?? []).map((group) => group.trim().replace(/\s*\(official\)$/i, " ✓")).join(" & ");

// As on the site: hidden only when every credit is blocked, a joint credit when all of it is.
export const isBlocked = (entry: ChapterEntry, blocked: Set<string>) => {
  const groups = entry.groups ?? [];
  return (
    blocked.size > 0 &&
    groups.length > 0 &&
    groups.every(
      (group) =>
        blocked.has(groupKey(group)) ||
        group.split(" & ").every((part) => blocked.has(groupKey(part))),
    )
  );
};

export interface ChapterOptions {
  blocked: Set<string>;
  deduplicate: boolean;
  // Add each chapter's uploads that the site leaves out of its list, after the listed one.
  hidden: boolean;
}

// The list comes oldest first. Deduplicating keeps the upload the site shows first for each
// chapter, or another group's when that one is blocked; unnumbered chapters all stay.
export const parseChapters = (
  response: ChaptersResponse,
  sourceManga: SourceManga,
  { blocked, deduplicate, hidden }: ChapterOptions,
): Chapter[] => {
  // Numbering that restarts each volume repeats a number across volumes.
  const reset = response.numbersReset === true;
  const kept: ChapterEntry[] = [];
  const slots = new Map<string, number>();
  for (const entry of response.chapters ?? []) {
    if (isBlocked(entry, blocked)) continue;
    if (!deduplicate || entry.number == null) {
      kept.push(entry);
      continue;
    }
    const slot = reset ? `${entry.volume ?? ""}|${entry.number}` : entry.number;
    const position = slots.get(slot);
    if (position === undefined) {
      slots.set(slot, kept.length);
      kept.push(entry);
    } else if (kept[position]?.alt && !entry.alt) {
      kept[position] = entry;
    }
  }
  // A hidden upload is known only by its id, so it borrows its chapter's number and title.
  const listed = new Set((response.chapters ?? []).map(({ id }) => id));
  const added = new Set<string>();
  const rows = hidden
    ? kept.flatMap((entry) => [
        entry,
        ...(entry.also ?? [])
          .filter((id) => !listed.has(id) && !added.has(id))
          .map((id) => {
            added.add(id);
            return { ...entry, id, groups: [], pages: null };
          }),
      ])
    : kept;
  const volumeOf = (entry: ChapterEntry) => Number.parseFloat(String(entry.volume ?? ""));
  const numberOf = (entry: ChapterEntry) => Number.parseFloat(entry.number ?? "");
  // The app groups uploads by chapter number alone, so a restarted number takes its volume as a
  // decimal suffix after the lowest volume using it: Volume 2's chapter 1 becomes 1.002.
  const unassigned =
    Math.floor(Math.max(0, ...kept.map(volumeOf).filter((volume) => Number.isFinite(volume)))) + 1;
  const suffixOf = (entry: ChapterEntry) => {
    const volume = volumeOf(entry);
    return Math.round(Number.isFinite(volume) ? volume : unassigned);
  };
  const lowest = new Map<number, number>();
  for (const entry of reset ? kept : []) {
    const number = numberOf(entry);
    lowest.set(number, Math.min(lowest.get(number) ?? Infinity, suffixOf(entry)));
  }
  const width = Math.max(3, String(unassigned).length);
  const chapterNumber = (entry: ChapterEntry) => {
    const number = numberOf(entry);
    if (!Number.isFinite(number)) return 0;
    const suffix = suffixOf(entry);
    if (!reset || suffix === lowest.get(number)) return number;
    const whole = Number.isInteger(number) ? `${number}.` : String(number);
    return Number(`${whole}${String(suffix).padStart(width, "0")}`);
  };

  const chapters = rows.map((entry, index): Chapter => {
    const volume = volumeOf(entry);
    const date = entry.date ?? entry.added;
    const groups = added.has(entry.id) ? "Hidden Upload" : creditOf(entry);
    return {
      chapterId: toChapterId(entry.id),
      sourceManga,
      langCode: "en",
      chapNum: chapterNumber(entry),
      title: entry.title?.trim() || (entry.number == null ? "Oneshot" : undefined),
      volume: Number.isFinite(volume) ? volume : 0,
      ...(groups && { version: groups }),
      ...(date && { publishDate: new Date(date) }),
      ...(entry.added && { creationDate: new Date(entry.added) }),
      sortingIndex: index + 1,
    };
  });
  return chapters.reverse();
};
