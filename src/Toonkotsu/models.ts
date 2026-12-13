/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { DiscoverSectionType, type Tag } from "@paperback/types";

export const BASE_URL = "https://toonkotsu.com";
export const IMAGE_URL = "https://img.toonkotsu.com";

// Keys from the previous site keep their names so the choices carry over.
export const STATE_KEYS = {
  // Renamed so every reader starts again from Safe and Suggestive.
  CONTENT_RATINGS: "toonkotsu_shown_ratings",
  TYPES: "toonkotsu_types",
  TITLE_LANGUAGE: "toonkotsu_title_language",
  COVER_EDITION: "toonkotsu_cover_edition",
  SHOW_SPOILERS: "toonkotsu_show_spoilers",
  DEDUPLICATE_CHAPTERS: "toonkotsu_deduplicate_chapters",
  HIDDEN_UPLOADS: "toonkotsu_hidden_uploads",
  BROWSE_ADULT: "toonkotsu_browse_adult",
  HIDDEN_TAGS: "toonkotsu_hidden_tags",
  HIDDEN_DETAILED_TAGS: "toonkotsu_hidden_detailed_tags",
  HIDDEN_PUBLISHERS: "toonkotsu_hidden_publishers",
  HIDDEN_GROUPS: "toonkotsu_hidden_groups",
  GENRE_SPOTLIGHT: "toonkotsu_genre_spotlight",
  PLATFORM_SPOTLIGHT: "toonkotsu_platform_spotlight",
  // Earlier layouts were saved under other keys: the previous site's reuses several section ids,
  // and either would hide the current default order.
  SECTION_ORDER: "toonkotsu_home_layout",
  HIDDEN_SECTIONS: "toonkotsu_hidden_home_sections",
} as const;

export const ROTATE = "rotate";
export const CHIPS = "chips";

export const SECTIONS = {
  WEEK: "popular-week",
  MOST_READ: "most-read",
  ADDED: "recently-added",
  PLATFORM: "platform",
  FRESH: "fresh",
  GENRE: "genre",
  BEST_OF: "best-of",
  LATEST: "latest",
  LONG: "long",
  GEMS: "gems",
  SHORT: "short",
  COMPLETED: "completed",
  POPULAR: "popular",
  TOP_RATED: "top-rated",
  UPDATED: "updated",
  MOST_VIEWED: "most-viewed",
  FORMAT: "format",
  GENRES: "genres",
} as const;

export type SectionId = (typeof SECTIONS)[keyof typeof SECTIONS];

export const SECTION_DEFINITIONS: Record<
  SectionId,
  { title: string; subtitle?: string; type: DiscoverSectionType }
> = {
  [SECTIONS.WEEK]: {
    title: "Most Popular This Week",
    subtitle: "The most read titles of the last 7 days",
    type: DiscoverSectionType.featured,
  },
  [SECTIONS.POPULAR]: { title: "Most Popular", type: DiscoverSectionType.genres },
  [SECTIONS.ADDED]: {
    title: "Recently Added",
    subtitle: "New to the catalogue",
    type: DiscoverSectionType.prominentCarousel,
  },
  [SECTIONS.GENRE]: { title: "Most Popular by Genre", type: DiscoverSectionType.simpleCarousel },
  [SECTIONS.PLATFORM]: {
    title: "Most Popular on a Platform",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.FRESH]: {
    title: "New and Popular Right Now",
    subtitle: "Added in the last month, most read first",
    type: DiscoverSectionType.featured,
  },
  [SECTIONS.LATEST]: { title: "Latest Titles", type: DiscoverSectionType.chapterUpdates },
  [SECTIONS.LONG]: {
    title: "Long and Finished",
    subtitle: "Completed series of 100 chapters or more",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.GEMS]: {
    title: "Little Known, Well Rated",
    subtitle: "Rated 8 or more, the fewest reads first",
    type: DiscoverSectionType.featured,
  },
  [SECTIONS.UPDATED]: {
    title: "Updated This Week",
    subtitle: "A new chapter in the last 7 days",
    type: DiscoverSectionType.chapterUpdates,
  },
  [SECTIONS.SHORT]: {
    title: "Short Reads",
    subtitle: "Finished in 30 chapters or fewer",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.COMPLETED]: {
    title: "Finished and Loved",
    subtitle: "Completed series, top rated first",
    type: DiscoverSectionType.simpleCarousel,
  },
  [SECTIONS.MOST_READ]: { title: "Most Read", type: DiscoverSectionType.genres },
  [SECTIONS.TOP_RATED]: { title: "Top Rated", type: DiscoverSectionType.genres },
  [SECTIONS.MOST_VIEWED]: { title: "Most Viewed", type: DiscoverSectionType.genres },
  [SECTIONS.BEST_OF]: { title: "The Best Of", type: DiscoverSectionType.genres },
  [SECTIONS.FORMAT]: { title: "Top Format", type: DiscoverSectionType.genres },
  [SECTIONS.GENRES]: { title: "Genres", type: DiscoverSectionType.genres },
};

export const SECTION_IDS = Object.values(SECTIONS);

// Lists the site serves outside browse, as search metadata names them.
export const LISTS = {
  "popular:day": "/api/home/popular?period=day",
  "popular:week": "/api/home/popular?period=week",
  "popular:month": "/api/home/popular?period=month",
  "popular:all": "/api/home/popular?period=all",
  "top:followed": "/api/top?kind=followed",
  "top:rated": "/api/top?kind=rated",
  "top:new": "/api/top?kind=new",
  "views:7": "/api/most-viewed?days=7",
  "views:30": "/api/most-viewed?days=30",
  "views:90": "/api/most-viewed?days=90",
} as const;

export type ListId = keyof typeof LISTS;

export const GENRE_CHOICES = [
  "Action",
  "Adventure",
  "Award Winning",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Gender Bender",
  "Gourmet",
  "Historical",
  "Horror",
  "Mahou Shoujo",
  "Martial Arts",
  "Mecha",
  "Mystery",
  "Psychological",
  "Romance",
  "School Life",
  "Sci-Fi",
  "Shoujo Ai",
  "Shounen Ai",
  "Slice Of Life",
  "Supernatural",
  "Suspense",
  "Thriller",
  "Tragedy",
  "Yaoi",
  "Yuri",
  "Apocalypse",
  "Arranged Marriage",
  "Boys Love",
  "Childhood Friends",
  "Crime",
  "Cultivation",
  "Demons",
  "Dungeons",
  "Female Protagonist",
  "Food & Cooking",
  "Gag Comedy",
  "Game Elements",
  "Girls Love",
  "Harem",
  "Isekai",
  "Iyashikei",
  "Magic",
  "Military",
  "Monsters",
  "Murim",
  "Music",
  "Office Romance",
  "Overpowered Protagonist",
  "Regression",
  "Reincarnation",
  "Revenge",
  "Reverse Harem",
  "Sports",
  "Superpowers",
  "Survival",
  "Time Travel",
  "Transmigration",
  "Vampires",
  "Video Games",
  "Villainess",
  "Weak to Strong",
  "Zombies",
];

export const ROTATING_GENRES = [
  "Action",
  "Revenge",
  "Romance",
  "Fantasy",
  "Isekai",
  "Comedy",
  "Martial Arts",
  "Drama",
  "Mystery",
  "Horror",
  "Sci-Fi",
  "Slice Of Life",
  "Sports",
  "Thriller",
  "Reincarnation",
];

// The site's platform row: the label it shows, then the publisher it asks for.
export const PLATFORMS: [string, string][] = [
  ["Tapas", "Tapas"],
  ["INKR", "INKR Comics"],
  ["WEBTOON", "Webtoon"],
  ["WebComics", "WebComics"],
  ["MANGA Plus", "MANGA Plus"],
  ["Pocket Comics", "Pocket Comics"],
  ["Manta", "Manta"],
  ["Manga Planet", "Manga Planet"],
  ["Manga UP!", "Manga Up!"],
  ["Lezhin", "Lezhin"],
  ["Comikey", "Comikey"],
  ["Kodansha", "Kodansha Comics"],
  ["VIZ", "VIZ Media"],
  ["Toomics", "Toomics"],
  ["Seven Seas", "Seven Seas Entertainment"],
  ["Yen Press", "Yen Press"],
  ["Tappytoon", "Tappytoon"],
  ["Daycomics", "Daycomics"],
  ["DLsite", "DLsite"],
  ["Marvel", "Marvel Comics"],
  ["Image", "Image Comics"],
  ["DC", "DC Comics"],
  ["Dark Horse", "Dark Horse Comics"],
  ["IDW", "IDW Publishing"],
  ["Mad Cave", "Mad Cave Studios"],
  ["TOKYOPOP", "TOKYOPOP"],
  ["K MANGA", "K MANGA"],
  ["Alpha Manga", "Alpha Manga"],
  ["J-Novel Club", "J-Novel Club"],
  ["Dynamite", "Dynamite Entertainment"],
  ["FAKKU", "FAKKU"],
  ["BOOM!", "Boom! Studios"],
  ["Renta!", "Renta!"],
  ["Oni Press", "Oni Press"],
  ["DENPA", "DENPA BOOKS"],
  ["MangaPlaza", "MangaPlaza"],
  ["Irodori", "Irodori Comics"],
  ["Crunchyroll", "Crunchyroll"],
  ["Ignition", "Ignition Press"],
  ["One Peace", "One Peace Books"],
  ["SuBLime", "SuBLime"],
  ["Animate", "Animate International"],
  ["Coolmic", "Coolmic"],
];

// The first platforms in the site's order, which a rotating row picks from.
export const ROTATING_PLATFORM_COUNT = 15;

export const DEFAULT_CONTENT_RATINGS = ["safe", "suggestive"];

// What search and the rows the site browses ask for; the site tells the adult ratings apart there.
export const BROWSE_ADULT_OPTIONS: Tag[] = [
  { id: "same", title: "Same as Content Ratings" },
  { id: "none", title: "Safe & Suggestive" },
  { id: "erotica", title: "Up to Erotica" },
  { id: "pornographic", title: "Up to Pornographic" },
];

export const BROWSE_RATING_LADDER: Record<string, string[]> = {
  none: ["safe", "suggestive"],
  erotica: ["safe", "suggestive", "erotica"],
  pornographic: ["safe", "suggestive", "erotica", "pornographic"],
};

export const SETTINGS_RATING_OPTIONS: Tag[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "adult", title: "Adult (Erotica & Pornographic)" },
];

export const CONTENT_RATING_OPTIONS: Tag[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
  { id: "pornographic", title: "Pornographic" },
];

// The ids are the ones saved for the previous site.
export const TYPE_OPTIONS = [
  { id: "manga", title: "Manga", origin: "ja" },
  { id: "manhwa", title: "Manhwa", origin: "ko" },
  { id: "manhua", title: "Manhua", origin: "zh" },
  { id: "oel", title: "Comics", origin: "en" },
];

export const TITLE_LANGUAGE_OPTIONS: Tag[] = [
  { id: "english", title: "English" },
  { id: "native", title: "Native" },
];

export const COVER_EDITION_OPTIONS: Tag[] = [
  { id: "english", title: "English" },
  { id: "original", title: "Original" },
];

export const DEMOGRAPHIC_OPTIONS: Tag[] = [
  { id: "shounen", title: "Shounen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "seinen", title: "Seinen" },
  { id: "josei", title: "Josei" },
  { id: "none", title: "None" },
];

export const STATUS_OPTIONS: Tag[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "On Hiatus" },
  { id: "cancelled", title: "Cancelled" },
];

export const TAG_MODE_OPTIONS: Tag[] = [
  { id: "all", title: "All" },
  { id: "any", title: "Any" },
];

export const SCORE_OPTIONS: Tag[] = [6, 7, 8, 9].map((score) => ({
  id: String(score),
  title: `${score}+`,
}));

// The site's presets, as the `min-max` it sends for each.
export const CHAPTER_COUNT_OPTIONS: Tag[] = [
  { id: "-30", title: "Up to 30" },
  { id: "30-100", title: "30 to 100" },
  { id: "100-200", title: "100 to 200" },
  { id: "200-", title: "200 or More" },
];

// Each is the least weight a detailed tag may have on a title.
export const WEIGHT_OPTIONS: Tag[] = [
  { id: "0", title: "Defining" },
  { id: "1", title: "Core" },
  { id: "2", title: "Recurrent" },
  { id: "3", title: "Incidental" },
];

export const UPDATED_OPTIONS: Tag[] = [
  { id: "1", title: "Today" },
  { id: "7", title: "This Week" },
  { id: "30", title: "This Month" },
  { id: "90", title: "The Last 3 Months" },
  { id: "365", title: "This Year" },
];

export const ADDED_OPTIONS: Tag[] = [
  { id: "7", title: "This Week" },
  { id: "30", title: "This Month" },
  { id: "90", title: "The Last 3 Months" },
];

export const LETTER_OPTIONS: Tag[] = [
  // The site asks for titles starting with anything but a letter as `0`.
  { id: "0", title: "#" },
  ..."abcdefghijklmnopqrstuvwxyz".split("").map((id) => ({ id, title: id.toUpperCase() })),
];

// The site's sorts and their reversed labels; `-reversed` asks it for `dir=asc`.
export const SORT_OPTIONS = [
  { id: "relevance", label: "Best Match" },
  { id: "follows", label: "Most Read" },
  { id: "follows-reversed", label: "Least Read" },
  { id: "rating", label: "Top Rated" },
  { id: "rating-reversed", label: "Lowest Rated" },
  { id: "updated", label: "Latest Chapter" },
  { id: "updated-reversed", label: "Oldest Update" },
  { id: "added", label: "Recently Added" },
  { id: "added-reversed", label: "First Added" },
  { id: "title", label: "Title, A to Z" },
  { id: "title-reversed", label: "Title, Z to A" },
  { id: "year", label: "Newest First" },
  { id: "year-reversed", label: "Oldest First" },
];

// The site's tag groups, by their `/api/tags` group id, in the order its filter lists them.
export const TAG_GROUPS = [
  { id: "genre", title: "Genres" },
  { id: "format", title: "Formats" },
  { id: "theme", title: "Themes" },
  { id: "content", title: "Content" },
];

// The detailed tag kinds the site lists on `/tags/{id}-{slug}`.
export const DETAILED_TAG_KINDS = [
  { id: 542, slug: "themes", title: "Themes" },
  { id: 563, slug: "narrative-tropes", title: "Narrative Tropes" },
  { id: 540, slug: "character-archetype", title: "Character Archetype" },
  { id: 543, slug: "character-traits", title: "Character Traits" },
  { id: 544, slug: "character-types", title: "Character Types" },
  { id: 566, slug: "relationship", title: "Relationship" },
  { id: 538, slug: "occupations", title: "Occupations" },
  { id: 545, slug: "species-creatures", title: "Species and Creatures" },
  { id: 539, slug: "settings", title: "Settings" },
  { id: 535, slug: "locations", title: "Locations" },
  { id: 2759, slug: "world-building", title: "World Building" },
  { id: 1314, slug: "time-period", title: "Time Period" },
  { id: 2760, slug: "tone", title: "Tone" },
  { id: 537, slug: "activities", title: "Activities" },
  { id: 1071, slug: "objects", title: "Objects" },
  { id: 430, slug: "audience-demographics", title: "Audience Demographics" },
  { id: 562, slug: "work-info", title: "Work Info" },
  { id: 73, slug: "derivative-work", title: "Derivative Work" },
  { id: 565, slug: "sexual-content", title: "Sexual Content" },
];

// The same detailed tags are rated 1 for suggestive and 2 for adult.
export interface DetailedTag {
  id: string;
  title: string;
  rated: number;
}

export type TriState = Record<string, "included" | "excluded">;

// Tags are encoded names and the publisher a plain one; detailed tags are the site's ids.
export type SearchMetadata = {
  list?: ListId;
  tags?: TriState;
  tagMode?: string;
  detailed?: TriState;
  weight?: string;
  spoilers?: boolean;
  ratings?: string[];
  types?: string[];
  statuses?: string[];
  demographics?: string[];
  publisher?: string;
  score?: string;
  updated?: string;
  added?: string;
  letter?: string;
  chapters?: string;
  year?: string;
  author?: string;
  sort?: string;
};

export type PageMetadata = {
  page?: number;
};

export interface Editions {
  e?: string | null;
  o?: string | null;
}

// A title as every list answers it. The flags are present only when they are true.
export interface Card {
  id: string;
  title: string;
  altTitle?: string | null;
  native?: string | null;
  cover?: string | null;
  status?: string | null;
  year?: number | null;
  rating?: number | null;
  follows?: number | null;
  authors?: string[] | null;
  artists?: string[] | null;
  originalLanguage?: string | null;
  demographic?: string | null;
  chapters?: number | null;
  publisher?: string | null;
  tagNames?: string[] | null;
  genres?: string[] | null;
  adult?: boolean;
  suggestive?: boolean;
  editions?: Editions | null;
  latest?: LatestChapter | null;
}

export interface LatestChapter {
  id: string;
  label?: string | null;
  date?: string | null;
}

// `page` and `pages` count from zero and are missing from the lists that do not page.
export interface CardList {
  items?: Card[];
  page?: number;
  pages?: number | null;
}

export interface ChapterEntry {
  id: string;
  volume?: string | number | null;
  number?: string | null;
  title?: string | null;
  pages?: number | null;
  date?: string | null;
  added?: string | null;
  groups?: string[] | null;
  // The upload the site lists after another group's for the same chapter.
  alt?: boolean;
  // Other uploads of this chapter, including ones the site leaves out of its list.
  also?: string[] | null;
}

export interface ChaptersResponse {
  chapters?: ChapterEntry[];
  numbersReset?: boolean;
}

export interface LatestResponse {
  items?: { manga: Card; chapters?: ChapterEntry[] }[];
}

export interface UpdatesResponse {
  updates?: { mangaId: string; chapterId: string; label?: string | null; date?: string | null }[];
}

export interface SiteTag {
  id: string;
  name: string;
  group: string;
}

export interface Settings {
  ratings: string[];
  // What the site's browse is asked for, which can tell erotica from pornographic.
  browse: string[];
  origins: string[];
  native: boolean;
  original: boolean;
  tags: Set<string>;
  detailed: string[];
  publishers: Set<string>;
}
