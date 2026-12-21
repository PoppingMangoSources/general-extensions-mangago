/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { type JSONObject, type Tag } from "@paperback/types";

export const DEFAULT_DOMAIN = "https://mangavyvy.net";
export const SEARCH_PATH = "search";
// v3: the site's redesign names each genre chip by its own text.
export const GENRES_KEY = "vymanga_search_genres_v3";

export const SECTIONS = {
  POPULAR: "popular",
  LATEST_UPDATES: "latest_updates",
  TOP_RATED: "top_rated",
  NEWEST: "newest",
  GENRES: "genres",
} as const;

export const BROWSE_SORT: Record<string, string> = {
  [SECTIONS.LATEST_UPDATES]: "updated_at",
  [SECTIONS.TOP_RATED]: "scored",
  [SECTIONS.NEWEST]: "created_at",
};

export const CARD_SELECTOR = ".comic-card > a";
export const SLIDE_SELECTOR = "article.hero-slide";
export const NEXT_PAGE_SELECTOR = "[rel=next]";

export const DETAILS_SELECTOR = ".div-manga";
export const THUMB_SELECTOR = "img.manga-cover-main";
export const DESC_SELECTOR = ".summary > .content";
export const STATUS_SELECTOR = ".v2-hero-head span span";

export const CHAPTER_SELECTOR = "a.list-chapter";
export const PAGE_SELECTOR = ".carousel-item > img";

export const GENRE_OPTION_SELECTOR = ".checkbox-genre[data-value]";

export interface PageMetadata extends JSONObject {
  page?: number;
}

export interface SearchMetadata extends JSONObject {
  author?: string;
  searchType?: string[];
  searchDescription?: boolean;
  status?: string[];
  order?: string[];
  genres?: Record<string, "included" | "excluded">;
}

export type OptionItem = {
  id: string;
  value: string;
};

export type MangaCard = {
  mangaId: string;
  title: string;
  imageUrl: string;
  subtitle?: string;
  adult: boolean;
};

export const STATUS_OPTIONS: Tag[] = [
  { id: "", title: "All" },
  { id: "0", title: "Ongoing" },
  { id: "1", title: "Completed" },
];

export const SORT_OPTIONS: OptionItem[] = [
  { id: "viewed", value: "Most Viewed" },
  { id: "scored", value: "Top Rated" },
  { id: "created_at", value: "Newest" },
  { id: "updated_at", value: "Latest Update" },
];

export const SORTING_OPTIONS = SORT_OPTIONS.map((option) => ({
  id: option.id,
  label: option.value,
}));

export const ORDER_OPTIONS: Tag[] = [
  { id: "desc", title: "Descending" },
  { id: "asc", title: "Ascending" },
];

export const SEARCH_TYPE_OPTIONS: Tag[] = [
  { id: "0", title: "Contains" },
  { id: "1", title: "Begins with" },
  { id: "2", title: "Ends with" },
];

export const ADULT_GENRE_NAMES: ReadonlySet<string> = new Set([
  "adult",
  "mature",
  "smut",
  "ecchi",
  "hentai",
  "erotica",
  "pornographic",
  "18+",
  "nsfw",
]);
