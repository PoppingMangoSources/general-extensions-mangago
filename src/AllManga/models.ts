// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Chapter, ContentRating, SortingOption, Tag } from "@paperback/types";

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

export const RANDOM_QUERY = `query($format: String!, $allowAdult: Boolean) {
  queryRandomRecommendation(format: $format, allowAdult: $allowAdult) {
    _id name thumbnail englishName
  }
}`;

export const SEARCH_QUERY = `query($search: SearchInput, $size: Int, $page: Int, $translationType: VaildTranslationTypeMangaEnumType, $countryOrigin: VaildCountryOriginEnumType) {
  mangas(search: $search, limit: $size, page: $page, translationType: $translationType, countryOrigin: $countryOrigin) {
    edges { _id name thumbnail englishName }
  }
}`;

export const LATEST_QUERY = `query($search: SearchInput, $size: Int, $page: Int, $translationType: VaildTranslationTypeMangaEnumType, $countryOrigin: VaildCountryOriginEnumType) {
  mangas(search: $search, limit: $size, page: $page, translationType: $translationType, countryOrigin: $countryOrigin) {
    edges { _id name thumbnail englishName availableChapters availableChaptersDetail lastChapterDate }
  }
}`;

export const DETAILS_QUERY = `query($id: String!) {
  manga(_id: $id) { _id name thumbnail description authors genres tags status altNames englishName type }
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
  { id: "", label: "Update" },
  { id: "Name_ASC", label: "Name Ascending" },
  { id: "Name_DESC", label: "Name Descending" },
];

export const COUNTRIES: Tag[] = [
  { id: "ALL", title: "All" },
  { id: "JP", title: "Japan" },
  { id: "CN", title: "China" },
  { id: "KR", title: "Korea" },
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
  genres?: GenreStates;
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
    altNames?: string[] | null;
    thumbnail?: string | null;
    description?: string | null;
    authors?: string[] | null;
    genres?: string[] | null;
    tags?: string[] | null;
    status?: string | null;
    type?: string | null;
  } | null;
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
  score: string | undefined;
  views: string | undefined;
  chapterCount: number | undefined;
  latestChapter: string | undefined;
  publishDate: Date | undefined;
};

export type ParsedChapter = Omit<Chapter, "sourceManga">;
