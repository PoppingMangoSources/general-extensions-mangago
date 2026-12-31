/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  DiscoverSectionType,
  type DiscoverSection,
  type JSONObject,
  type SortingOption,
  type Tag,
} from "@paperback/types";

export const DOMAIN = "https://yaoi.me";

// Both ship in the site's reader script, the same for every visitor.
export const SIGN_KEY = "85cedf4fed3602c3a35c18010b502584dee9594708ba673052d562c7f2b1a9de";
export const SEAL_KEY = "10dd8dff9911000f9286d3dfd8b9f72b3f763c2f783f89f5c384cff4a11988ac";

// The widths the site serves a page at. A wider page comes as it was uploaded.
export const PAGE_WIDTHS = [90, 140, 200, 260, 360, 500, 720, 1000, 1400];

// The site ignores hidden genres and tags past this many.
export const MAX_HIDDEN = 40;

export const STATE_KEYS = {
  DEDUPLICATE_CHAPTERS: "yaoime_deduplicate_chapters",
  CHAPTER_LANGUAGES: "yaoime_chapter_languages",
  CONTENT_RATINGS: "yaoime_content_ratings",
  CONTENT_TYPES: "yaoime_content_types",
  HIDDEN_GENRES: "yaoime_hidden_genres",
  HIDDEN_TAGS: "yaoime_hidden_tags",
  OFFICIAL_ONLY: "yaoime_official_only",
  SECTION_ORDER: "yaoime_section_order",
  TITLE_LANGUAGE: "yaoime_title_language",
  VISIBLE_SECTIONS: "yaoime_visible_sections",
} as const;

export const SECTIONS = {
  POPULAR: "popular",
  BINGE: "binge",
  TRENDING: "trending",
  TOP_RATED: "top-rated",
  LATEST: "latest",
  BOOKMARKED: "bookmarked",
  HIDDEN_GEMS: "hidden-gems",
  TALKED: "talked",
  RISING: "rising",
  GENRES: "genres",
} as const;

export type SectionId = (typeof SECTIONS)[keyof typeof SECTIONS];

export const SECTION_DEFINITIONS: Record<SectionId, DiscoverSection> = {
  [SECTIONS.POPULAR]: {
    id: SECTIONS.POPULAR,
    title: "Popular Updates",
    type: DiscoverSectionType.featured,
  },
  [SECTIONS.BINGE]: {
    id: SECTIONS.BINGE,
    title: "Binge-Worthy",
    type: DiscoverSectionType.prominentCarousel,
  },
  [SECTIONS.TRENDING]: {
    id: SECTIONS.TRENDING,
    title: "Trending Now",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.TOP_RATED]: {
    id: SECTIONS.TOP_RATED,
    title: "Top Rated",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.LATEST]: {
    id: SECTIONS.LATEST,
    title: "Latest Releases",
    type: DiscoverSectionType.chapterUpdates,
  },
  [SECTIONS.BOOKMARKED]: {
    id: SECTIONS.BOOKMARKED,
    title: "Most Bookmarked",
    type: DiscoverSectionType.featured,
  },
  [SECTIONS.HIDDEN_GEMS]: {
    id: SECTIONS.HIDDEN_GEMS,
    title: "Hidden Gems",
    type: DiscoverSectionType.prominentCarousel,
  },
  [SECTIONS.TALKED]: {
    id: SECTIONS.TALKED,
    title: "Most Talked About",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.RISING]: {
    id: SECTIONS.RISING,
    title: "Rising",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.GENRES]: {
    id: SECTIONS.GENRES,
    title: "Genres",
    type: DiscoverSectionType.genres,
  },
};

// Rows the site's home page builds unless told not to, which this source does not show.
export const UNUSED_HOME_ROWS = ["continue", "reviews", "creators", "about"];

export const SECTION_IDS = Object.values(SECTIONS);
export const SECTION_OPTIONS: Tag[] = SECTION_IDS.map((id) => ({
  id,
  title: SECTION_DEFINITIONS[id].title,
}));

export const TYPE_OPTIONS: Tag[] = [
  { id: "doujinshi", title: "Doujinshi" },
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "oel", title: "OEL" },
  { id: "novel", title: "Novel" },
  { id: "other", title: "Other" },
];

export const CONTENT_RATING_OPTIONS: Tag[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
  { id: "pornographic", title: "Pornographic" },
];

// Every language the site has chapters in, most used first.
export const LANGUAGE_OPTIONS: Tag[] = [
  ["en", "English"],
  ["ja", "Japanese"],
  ["zh", "Chinese"],
  ["vi", "Vietnamese"],
  ["id", "Indonesian"],
  ["es", "Spanish"],
  ["ko", "Korean"],
  ["pl", "Polish"],
  ["tr", "Turkish"],
  ["fr", "French"],
  ["it", "Italian"],
  ["ru", "Russian"],
  ["pt", "Portuguese"],
  ["hu", "Hungarian"],
  ["uk", "Ukrainian"],
  ["cs", "Czech"],
  ["th", "Thai"],
  ["ar", "Arabic"],
  ["es-419", "Spanish (LATAM)"],
  ["mn", "Mongolian"],
  ["de", "German"],
  ["fa", "Persian"],
  ["pt-br", "Portuguese (BR)"],
  ["ca", "Catalan"],
  ["sk", "Slovak"],
  ["bg", "Bulgarian"],
  ["ro", "Romanian"],
  ["bn", "Bengali"],
  ["km", "Khmer"],
  ["he", "Hebrew"],
  ["my", "Burmese"],
  ["ms", "Malay"],
  ["nl", "Dutch"],
  ["hi", "Hindi"],
  ["kk", "Kazakh"],
  ["hr", "Croatian"],
  ["fi", "Finnish"],
  ["sr", "Serbian"],
  ["el", "Greek"],
  ["sv", "Swedish"],
  ["no", "Norwegian"],
].map(([id, title]) => ({ id, title }));

export const TITLE_LANGUAGE_OPTIONS: Tag[] = [
  { id: "site", title: "Site Default" },
  { id: "en", title: "English" },
  { id: "romaji", title: "Romanized" },
  { id: "native", title: "Original" },
];

export const GENRES: Tag[] = [
  "Boys Love",
  "Doujinshi",
  "Romance",
  "Shotacon",
  "Drama",
  "Comedy",
  "School Life",
  "Slice of Life",
  "Mature",
  "Fantasy",
  "Supernatural",
  "Gender Bender",
  "Psychological",
  "Tragedy",
  "Historical",
  "Action",
  "Mystery",
  "Adventure",
  "Sci-Fi",
  "Horror",
  "Sports",
  "Music",
  "Lolicon",
  "Gourmet",
  "Martial Arts",
  "Shoujo",
  "Thriller",
  "Seinen",
  "Josei",
  "Harem",
  "Shounen",
  "Award Winning",
  "Suspense",
  "Shoujo Ai",
  "Mecha",
  "Girls Love",
  "Yuri",
  "Mahou Shoujo",
].map((title) => ({ id: encodeURIComponent(title), title }));

export const DEFAULT_LANGUAGES = ["en"];
export const DEFAULT_TYPES = TYPE_OPTIONS.map(({ id }) => id);
export const DEFAULT_RATINGS = CONTENT_RATING_OPTIONS.map(({ id }) => id);

export const SORT_OPTIONS: SortingOption[] = [
  // The app keeps the first sort it was given, even once there is text to search for, so Relevance
  // leads the list always. Without text the site answers it with the latest updates.
  { id: "relevance", label: "Relevance" },
  { id: "update-desc", label: "Recently Updated" },
  { id: "update-asc", label: "Oldest Update" },
  { id: "create-desc", label: "Recently Added" },
  { id: "create-asc", label: "First Added" },
  // The site sorts by popularity rank, where the most popular title is number one.
  { id: "popular-asc", label: "Most Popular" },
  { id: "popular-desc", label: "Least Popular" },
  { id: "rating-desc", label: "Highest Rated" },
  { id: "rating-asc", label: "Lowest Rated" },
  { id: "chapters-desc", label: "Most Chapters" },
  { id: "chapters-asc", label: "Fewest Chapters" },
  { id: "pages-desc", label: "Most Pages" },
  { id: "pages-asc", label: "Fewest Pages" },
  { id: "volumes-desc", label: "Most Volumes" },
  { id: "volumes-asc", label: "Fewest Volumes" },
  { id: "year-desc", label: "Newest Year" },
  { id: "year-asc", label: "Oldest Year" },
  { id: "pubstart-desc", label: "Latest Published" },
  { id: "pubstart-asc", label: "Earliest Published" },
  { id: "az-asc", label: "Title A–Z" },
  { id: "az-desc", label: "Title Z–A" },
  { id: "random", label: "Random" },
];

export const UPDATED_WITHIN_OPTIONS: Tag[] = [
  { id: "1", title: "24 Hours" },
  { id: "7", title: "A Week" },
  { id: "30", title: "A Month" },
  { id: "90", title: "3 Months" },
  { id: "365", title: "A Year" },
];

export interface SearchFilters {
  genres: Tag[];
  tags: Tag[];
  types: Tag[];
  statuses: Tag[];
  ratings: Tag[];
  demographics: Tag[];
  languages: Tag[];
}

export interface Preferences {
  deduplicateChapters: boolean;
  chapterLanguages: string[];
  contentRatings: string[];
  contentTypes: string[];
  hiddenGenres: string[];
  hiddenTags: string[];
  officialOnly: boolean;
  titleLanguage: string;
}

export type TriState = Record<string, "included" | "excluded">;

export interface SearchMetadata extends JSONObject {
  anime?: boolean;
  artist?: string;
  author?: string;
  demographics?: string[];
  genres?: TriState;
  languages?: string[];
  licensed?: boolean;
  minChapters?: string;
  maxChapters?: string;
  minPages?: string;
  minRating?: string;
  maxRating?: string;
  publisher?: string;
  ratings?: string[];
  statuses?: string[];
  tags?: TriState;
  types?: string[];
  updatedWithin?: string;
  yearFrom?: string;
  yearTo?: string;
}

export interface PageMetadata extends JSONObject {
  page: number;
  // What the home page already showed of a row, so its full list does not repeat it.
  shown?: string[];
}

// The title page's chapter list ships every chapter with each of its uploads, best first. An upload
// is read at /chapter/<s>/<id>, where s is the source's id for this one series.
export interface ChapterVariant {
  id: number;
  s: number;
  lang?: string;
  // Set on an upload that no longer opens.
  d?: unknown;
}

export interface ChapterGroup {
  label: string;
  num: number | null;
  numReal?: number;
  vol?: number | null;
  extra?: boolean;
  after?: number | null;
  createdAt?: number;
  variants: ChapterVariant[];
}

export interface MangaCard {
  mangaId: string;
  title: string;
  imageUrl: string;
  status?: string;
  typeName?: string;
  rating?: string;
  chapter?: string;
  chapterId?: string;
  publishDate?: Date;
  contentRating: "safe" | "suggestive" | "erotica" | "pornographic";
}

export interface ReaderChapter {
  pages: { hash?: string; w?: number }[];
  // The page hashes again, encrypted; the ones in `pages` then open nothing.
  sealed?: string;
}
