// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Chapter, ContentRating, MangaInfo, SortingOption, Tag } from "@paperback/types";

export const DOMAIN = "https://mkissa.to";
export const API_URL = "https://api.mkissa.net/api";
export const IMAGE_CDN = "https://wp.youtube-anime.com";
export const IMAGE_SERVER = "https://ytimgf.youtube-anime.com";

export const PAGE_SIZE = 20;

export const POPULAR_QUERY = `query($type: VaildPopularTypeEnumType!, $size: Int!, $page: Int, $dateRange: Int, $allowAdult: Boolean, $allowUnknown: Boolean) {
  queryPopular(type: $type, size: $size, dateRange: $dateRange, page: $page, allowAdult: $allowAdult, allowUnknown: $allowUnknown) {
    recommendations {
      anyCard { _id name thumbnail englishName nativeName score availableChapters }
      pageStatus { views }
    }
  }
}`;

// Named after the fields of the queries above and below, so the same parsers read them
export const TRENDING_QUERY = `query($pageSearch: queryPageInput!) {
  queryPopular: queryLatestPageStatus(pageSearch: $pageSearch) {
    recommendations {
      anyCard { _id name thumbnail englishName score availableChapters }
    }
  }
}`;

export const ADAPTATIONS_QUERY = `query($season: String, $year: Int, $size: Int, $page: Int, $allowAdult: Boolean) {
  mangas: seasonAdaptationMangas(season: $season, year: $year, limit: $size, page: $page, translationType: sub, allowAdult: $allowAdult, allowUnknown: false) {
    edges { _id name thumbnail englishName score availableChapters }
  }
}`;

// The API returns no tags at all unless their slugs are asked for
export const TAGS_QUERY = `query($allowAdult: Boolean) {
  queryTags(search: { queryType: Home, format: "manga", allowAdult: $allowAdult }, limit: 20, page: 1) {
    edges { name slug tagType }
  }
}`;

export const TAG_LIST_QUERY = `query($search: ListForTagInput!) {
  mangas: queryListForTag(search: $search) {
    edges { _id name thumbnail englishName score availableChapters }
  }
}`;

export const RANDOM_QUERY = `query($format: String!, $allowAdult: Boolean) {
  queryRandomRecommendation(format: $format, allowAdult: $allowAdult) {
    _id name thumbnail englishName
  }
}`;

export const SEARCH_QUERY = `query($search: SearchInput, $size: Int, $page: Int, $translationType: VaildTranslationTypeMangaEnumType, $countryOrigin: VaildCountryOriginEnumType) {
  mangas(search: $search, limit: $size, page: $page, translationType: $translationType, countryOrigin: $countryOrigin) {
    edges { _id name thumbnail englishName score availableChapters }
  }
}`;

export const LATEST_QUERY = `query($search: SearchInput, $size: Int, $page: Int, $translationType: VaildTranslationTypeMangaEnumType, $countryOrigin: VaildCountryOriginEnumType) {
  mangas(search: $search, limit: $size, page: $page, translationType: $translationType, countryOrigin: $countryOrigin) {
    edges { _id name thumbnail englishName availableChapters availableChaptersDetail lastChapterDate }
  }
}`;

export const DETAILS_QUERY = `query($id: String!) {
  manga(_id: $id) {
    _id name englishName nativeName altNames thumbnail thumbnails banner description authors genres tags status type
    score averageScore airedStart countryOfOrigin magazine relatedMangas
    pageStatus { views }
    siteRanks { entries { key position } }
  }
}`;

export const RELATED_QUERY = `query($ids: [String!]!, $authors: [String], $hasAuthors: Boolean!, $genres: [String], $hasGenres: Boolean!, $allowAdult: Boolean) {
  related: mangasWithIds(ids: $ids) { _id name thumbnail englishName isAdult availableChapters }
  byAuthor: mangas(search: { isManga: true, authors: $authors, sortBy: Popular, epRangeStart: 1, allowAdult: $allowAdult, allowUnknown: false }, limit: 20, page: 1, translationType: sub) @include(if: $hasAuthors) {
    edges { _id name thumbnail englishName }
  }
  similar: mangas(search: { isManga: true, genres: $genres, epRangeStart: 1, allowAdult: $allowAdult, allowUnknown: false }, limit: 12, page: 1, translationType: sub) @include(if: $hasGenres) {
    edges { _id name thumbnail englishName }
  }
}`;

export const CHAPTERS_QUERY = `query($id: String!, $showId: String!) {
  manga(_id: $id) { _id name availableChaptersDetail }
  episodeInfos(showId: $showId, episodeNumStart: 0, episodeNumEnd: 9999) { episodeIdNum notes uploadDates }
}`;

// The site's reader uses `chapterPages`, which wants a signed request; this one does not.
export const PAGES_QUERY = `query($mangaId: String!, $translationType: VaildTranslationTypeMangaEnumType!, $chapterString: String!, $limit: Int!) {
  chaptersForRead(mangaId: $mangaId, translationType: $translationType, chapterString: $chapterString, limit: $limit) {
    edges { streamerId pictureUrlHead pictureUrls }
  }
}`;

export const SORTING_OPTIONS: SortingOption[] = [
  { id: "Top", label: "Top" },
  { id: "Latest_Update", label: "Update" },
  { id: "Release_Year", label: "Release Year" },
  { id: "Name_ASC", label: "Name Ascending" },
  { id: "Name_DESC", label: "Name Descending" },
  { id: "Popular", label: "Popular" },
];

export const SEASONS = ["Winter", "Spring", "Summer", "Fall"];

export const COUNTRIES: Tag[] = [
  { id: "ALL", title: "All" },
  { id: "JP", title: "Japan" },
  { id: "CN", title: "China" },
  { id: "KR", title: "Korea" },
];

// The IDs are the number of days
export const POPULAR_RANGES: Tag[] = [
  { id: "1", title: "Daily" },
  { id: "7", title: "Weekly" },
  { id: "30", title: "Monthly" },
];

export const UPDATE_DAYS: Tag[] = [
  { id: "0", title: "Today" },
  { id: "1", title: "Yesterday" },
  { id: "2", title: "2 Days Ago" },
  { id: "3", title: "3 Days Ago" },
  { id: "4", title: "4 Days Ago" },
  { id: "5", title: "5 Days Ago" },
  { id: "6", title: "6 Days Ago" },
];

export const CHAPTER_COUNTS: Tag[] = [
  { id: "1-10", title: "1-10" },
  { id: "11-50", title: "11-50" },
  { id: "51-150", title: "51-150" },
  { id: "151-500", title: "151-500" },
  { id: "501-900", title: "501-900" },
  { id: "901-1200", title: "901-1200" },
  { id: "1201-2000", title: "1201-2000" },
  { id: "2001", title: "2001+" },
];

export const IMAGE_QUALITIES: Tag[] = [
  { id: "original", title: "Original" },
  { id: "800", title: "Wp-800" },
  { id: "480", title: "Wp-480" },
];

export const GENRES = [
  "4 Koma",
  "Action",
  "Adult",
  "Adventure",
  "Cars",
  "Comedy",
  "Cooking",
  "Crossdressing",
  "Dementia",
  "Demons",
  "Doujinshi",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Game",
  "Gender Bender",
  "Gyaru",
  "Harem",
  "Historical",
  "Horror",
  "Isekai",
  "Josei",
  "Kids",
  "Loli",
  "Magic",
  "Manhua",
  "Manhwa",
  "Martial Arts",
  "Mature",
  "Mecha",
  "Medical",
  "Military",
  "Monster Girls",
  "Music",
  "Mystery",
  "One Shot",
  "Parody",
  "Police",
  "Post Apocalyptic",
  "Psychological",
  "Reincarnation",
  "Reverse Harem",
  "Romance",
  "Samurai",
  "School",
  "Sci-Fi",
  "Seinen",
  "Shota",
  "Shoujo",
  "Shoujo Ai",
  "Shounen",
  "Shounen Ai",
  "Slice of Life",
  "Smut",
  "Space",
  "Sports",
  "Super Power",
  "Supernatural",
  "Suspense",
  "Thriller",
  "Tragedy",
  "Unknown",
  "Vampire",
  "Webtoons",
  "Yaoi",
  "Youkai",
  "Yuri",
  "Zombies",
];

export type GenreStates = Record<string, "included" | "excluded">;

export type PageMetadata = {
  page: number;
};

export type SearchMetadata = {
  country?: string[];
  updateDay?: string[];
  chapterCount?: string[];
  season?: string[];
  year?: string;
  author?: string;
  magazine?: string;
  genres?: GenreStates;
  /** One of POPULAR_RANGES, only set by its chip on the home page */
  popularRange?: string;
  /** Opens the website's own list of a tag, only set by its chip on the home page */
  tagSlug?: string;
};

export type GraphQLResponse<T> = {
  data?: T | null;
  errors?: { message: string }[];
};

export type MangaCard = {
  _id: string;
  name: string;
  englishName?: string | null;
  thumbnail?: string | null;
  score?: number | null;
  availableChapters?: { sub?: number | null } | null;
  availableChaptersDetail?: { sub?: string[] } | null;
  lastChapterDate?: {
    sub?: {
      year?: number | null;
      month?: number | null;
      date?: number | null;
      hour?: number | null;
      minute?: number | null;
      second?: number | null;
    } | null;
  } | null;
};

export type PopularData = {
  queryPopular: {
    recommendations: {
      anyCard?: MangaCard | null;
      pageStatus?: { views?: string | null } | null;
    }[];
  };
};

export type TagsData = {
  queryTags: { edges: { name: string; slug: string; tagType?: string | null }[] };
};

export type RandomData = {
  queryRandomRecommendation?: MangaCard[] | null;
};

export type MangaListData = {
  mangas: { edges: MangaCard[] };
};

export type DetailsData = {
  manga?: {
    _id: string;
    name: string;
    englishName?: string | null;
    nativeName?: string | null;
    altNames?: string[] | null;
    thumbnail?: string | null;
    thumbnails?: string[] | null;
    banner?: string | null;
    description?: string | null;
    authors?: string[] | null;
    genres?: string[] | null;
    tags?: string[] | null;
    status?: string | null;
    type?: string | null;
    score?: number | null;
    averageScore?: number | null;
    airedStart?: { year?: number | null } | null;
    countryOfOrigin?: string | null;
    magazine?: string | null;
    relatedMangas?: { relation: string; mangaId: string }[] | null;
    pageStatus?: { views?: string | null } | null;
    siteRanks?: { entries: { key: string; position: number }[] } | null;
  } | null;
};

export type RelatedData = {
  related?: ((MangaCard & { isAdult?: boolean | null }) | null)[] | null;
  byAuthor?: { edges: MangaCard[] } | null;
  similar?: { edges: MangaCard[] } | null;
};

export type ChaptersData = {
  manga?: { availableChaptersDetail?: { sub?: string[] } | null } | null;
  episodeInfos?:
    | {
        episodeIdNum: number | string;
        notes?: string | null;
        uploadDates?: { sub?: string | null } | null;
      }[]
    | null;
};

export type PagesData = {
  chaptersForRead?: {
    edges: {
      streamerId?: string | null;
      pictureUrlHead?: string | null;
      pictureUrls?: (string | { url?: string | null })[] | null;
    }[];
  } | null;
};

export type ParsedManga = {
  mangaId: string;
  title: string;
  imageUrl: string;
  contentRating: ContentRating;
  subtitle: string | undefined;
  score: string | undefined;
  views: string | undefined;
  chapterCount: number | undefined;
  latestChapter: string | undefined;
  publishDate: Date | undefined;
};

export type ParsedDetails = {
  mangaInfo: MangaInfo;
  authors: string[];
  genres: string[];
  /** How each related title is related, such as "Sequel", by its ID */
  relations: Record<string, string>;
};

export type ParsedChapter = Omit<Chapter, "sourceManga">;
