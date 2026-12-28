/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  DiscoverSectionType,
  type DiscoverSection,
  type JSONObject,
  type SortingOption,
} from "@paperback/types";

export const DOMAIN = "https://templecomic.com";
export const PAID_CHAPTER_SUFFIX = "#paid";

export const PAGE_SIZE = 20;

export interface BrowseSeries {
  series_slug: string;
  title: string;
  alternative_names?: string | null;
  thumbnail?: string | null;
  series_type?: string | null;
  status?: string | null;
  latest?: { name?: string | null } | null;
  update_chapter?: string | null;
  created_at?: string | null;
  total_views?: number;
}

// A chapter costs a price while it is early access.
export interface SiteChapter {
  chapter_slug: string;
  chapter_name: string;
  chapter_title?: string | null;
  price: number;
  created_at: string;
}

export interface ChaptersResponse {
  data: SiteChapter[];
  pagination: { nextCursor?: string | null };
}

// A listed novel holds its newest chapters where the catalog holds a summary of the last one.
export interface ListedNovel extends BrowseSeries {
  Chapter: SiteChapter[];
}

// The home page's Top Picks: every card once, and the cards each chip shows by position.
export interface TopPicks {
  cards: { href: string; title: string; views: number; cover: string }[];
  shelves: { key: string; label: string; picks: number[] }[];
}

// The schema.org block the series page embeds.
export interface ComicSeriesLd {
  "@type"?: string;
  name?: string | null;
  description?: string | null;
  image?: string | null;
  author?: { name?: string | null } | null;
  alternateName?: string[] | string | null;
  genre?: string[] | null;
}

export type PageMetadata = { page: number };

export type TrendingRange = "day" | "week" | "month";

export interface SearchMetadata extends JSONObject {
  status?: string;
  trending?: TrendingRange;
  topPicks?: string;
}

// The homepage's Trending tabs and the lists behind them.
export const TRENDING_RANGES: { id: TrendingRange; title: string; list: string }[] = [
  { id: "day", title: "Today", list: "dayRes" },
  { id: "week", title: "Week", list: "weekRes" },
  { id: "month", title: "Month", list: "mensualRes" },
];

export const SORTING_OPTIONS: SortingOption[] = [
  { id: "views", label: "Most Viewed" },
  { id: "updated", label: "Recently Updated" },
  { id: "created", label: "Newest" },
];

export const STATUS_OPTIONS = [
  { id: "", title: "All" },
  { id: "Ongoing", title: "Ongoing" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Completed", title: "Completed" },
  { id: "Canceled", title: "Canceled" },
  { id: "Dropped", title: "Dropped" },
];

export const SECTIONS = {
  FEATURED: "featured",
  NEW_SERIES: "new-series",
  TRENDING: "trending",
  LATEST: "latest",
  ONE_SHOT: "one-shots",
  STAFF_PICKS: "staff-picks",
  TOP_PICKS: "top-picks",
  NOVELS: "novels",
} as const;

export const DISCOVER_SECTIONS: DiscoverSection[] = [
  { id: SECTIONS.FEATURED, title: "Featured", type: DiscoverSectionType.featured },
  { id: SECTIONS.TRENDING, title: "Trending Series", type: DiscoverSectionType.genres },
  { id: SECTIONS.ONE_SHOT, title: "One Shot", type: DiscoverSectionType.simpleCarousel },
  { id: SECTIONS.LATEST, title: "Latest Updates", type: DiscoverSectionType.chapterUpdates },
  { id: SECTIONS.NEW_SERIES, title: "New Series", type: DiscoverSectionType.simpleCarousel },
  { id: SECTIONS.STAFF_PICKS, title: "Staff Picks", type: DiscoverSectionType.simpleCarousel },
  { id: SECTIONS.TOP_PICKS, title: "Top Picks", type: DiscoverSectionType.genres },
  { id: SECTIONS.NOVELS, title: "Novels", type: DiscoverSectionType.simpleCarousel },
];

// How long the reader may go without page images before the chapter is taken to have none, as a
// locked one does.
export const SITE_PAGE_SETTLE_MS = 10_000;

// The reader decrypts its image addresses in the page, so they are read from its React state, found
// by their shape.
export const READ_PAGES = `(settled) => {
  const isPages = (v) =>
    Array.isArray(v) && v.length > 0 && typeof v[0] === "string" && v[0].includes("/uploads/");
  const find = () => {
    // The shallowest depth each object was searched at; a deeper first visit must not hide it.
    const seen = new Map();
    const search = (value, depth) => {
      if (value === null || typeof value !== "object" || value.$$typeof || seen.get(value) <= depth) return null;
      seen.set(value, depth);
      if (isPages(value)) return value;
      // Long arrays are data of another shape; short ones include React's [value, deps] memo pairs.
      if (depth >= 2 || (Array.isArray(value) && value.length > 4)) return null;
      for (const child of Object.values(value)) {
        const found = search(child, depth + 1);
        if (found) return found;
      }
      return null;
    };
    for (const element of document.querySelectorAll("body *")) {
      const fiberKey = Object.keys(element).find((k) => k.startsWith("__reactFiber$"));
      let fiber = fiberKey && element[fiberKey];
      for (let level = 0; fiber && level < 6; level++, fiber = fiber.return) {
        let found = search(fiber.memoizedProps, 0);
        for (let hook = fiber.memoizedState; !found && hook; hook = hook.next) {
          found = search(hook.memoizedState, 0);
        }
        if (found) return found;
      }
    }
    return null;
  };
  const pages = find();
  return pages || (settled ? [] : null);
}`;
