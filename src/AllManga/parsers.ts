// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ContentRating, type MangaInfo, type Tag } from "@paperback/types";

import { getImageQuality, getShowAdult } from "./forms/settings";
import {
  GENRES,
  IMAGE_CDN,
  IMAGE_SERVER,
  type ChaptersData,
  type DetailsData,
  type GenreStates,
  type GraphQLResponse,
  type MangaCard,
  type MangaListData,
  type PagesData,
  type ParsedChapter,
  type ParsedManga,
  type PopularData,
  type RandomData,
} from "./models";

// The website finds a tag such as "format:long_strip" only by its exact name, so the ID keeps it
export function toGenreId(name: string): string {
  return GENRES.includes(name)
    ? name.replace(/[^A-Za-z0-9]+/g, "_")
    : encodeURIComponent(name).replace(
        /[!'*~]/g,
        (character) => `%${character.charCodeAt(0).toString(16)}`,
      );
}

// The website filters its genres and its other tags separately
export function filterGenres(
  states: GenreStates,
  state: "included" | "excluded",
): { genres: string[]; tags: string[] } {
  const ids = Object.entries(states)
    .filter((entry) => entry[1] === state)
    .map(([id]) => id);
  const genreIds = GENRES.map(toGenreId);

  return {
    genres: GENRES.filter((genre) => ids.includes(toGenreId(genre))),
    tags: ids.filter((id) => !genreIds.includes(id)).map((id) => decodeURIComponent(id)),
  };
}

function parseResponse<T>(body: string): T {
  const { data, errors } = JSON.parse(body) as GraphQLResponse<T>;

  if (errors?.length) {
    throw new Error(`AllManga returned an error: ${errors.map((e) => e.message).join("\n")}`);
  }
  if (!data) throw new Error("No data found in the response");
  return data;
}

function parseThumbnailUrl(thumbnail: string | null | undefined): string {
  const path = thumbnail?.trim() ?? "";
  return /^https?:\/\//.test(path)
    ? path
    : `${IMAGE_CDN}/aln.youtube-anime.com/${path.replace(/^\//, "")}?w=250`;
}

function parseCard(card: MangaCard): ParsedManga {
  const title = card.englishName || card.name;
  if (!card._id || !title) throw new Error("Manga without an ID or title in the list");

  const date = card.lastChapterDate?.sub;
  return {
    mangaId: card._id,
    title: Application.decodeHTMLEntities(title),
    imageUrl: parseThumbnailUrl(card.thumbnail),
    contentRating: getShowAdult() ? ContentRating.ADULT : ContentRating.MATURE,
    score: card.score?.toFixed(1),
    views: undefined,
    chapterCount: card.availableChapters?.sub ?? undefined,
    latestChapter: card.availableChaptersDetail?.sub?.[0],
    // The parts are in UTC, with months counted from zero
    publishDate: date?.year
      ? new Date(
          Date.UTC(
            date.year,
            date.month ?? 0,
            date.date ?? 1,
            date.hour ?? 0,
            date.minute ?? 0,
            date.second ?? 0,
          ),
        )
      : undefined,
  };
}

export function parsePopular(body: string): { mangas: ParsedManga[]; count: number } {
  const { recommendations } = parseResponse<PopularData>(body).queryPopular;

  return {
    mangas: recommendations.flatMap(({ anyCard, pageStatus }) => {
      if (!anyCard) return [];
      const views = Number(pageStatus?.views);
      return [
        {
          ...parseCard(anyCard),
          views: views
            ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
                views,
              )
            : undefined,
        },
      ];
    }),
    count: recommendations.length,
  };
}

export function parseRecommended(body: string): ParsedManga[] {
  return (parseResponse<RandomData>(body).queryRandomRecommendation ?? []).map(parseCard);
}

export function parseMangaList(body: string): ParsedManga[] {
  return parseResponse<MangaListData>(body).mangas.edges.map(parseCard);
}

export function parseMangaDetails(body: string): MangaInfo {
  const { manga } = parseResponse<DetailsData>(body);
  if (!manga?.name) throw new Error("No title found in the manga details");

  const names = [...(manga.genres ?? []), ...(manga.tags ?? [])]
    .map((name) => name.trim())
    .filter((name) => name !== "");
  const tags: Tag[] = [];
  for (const name of names) {
    // Some tags are slugs, such as "format:long_strip"
    const slug = /^[a-z]+:(.+)$/.exec(name)?.[1];
    const title =
      slug?.replaceAll("_", " ").replace(/(^|\s)[a-z]/g, (letter) => letter.toUpperCase()) ?? name;
    if (tags.some((tag) => tag.title.toLowerCase() === title.toLowerCase())) continue;
    tags.push({ id: toGenreId(name), title });
  }

  const genres = names.map((name) => name.toLowerCase());
  const status = manga.status?.toLowerCase() ?? "";
  const author = manga.authors?.map((name) => name.trim()).join(", ") || undefined;
  const primaryTitle = manga.englishName || manga.name;
  return {
    primaryTitle: Application.decodeHTMLEntities(primaryTitle),
    secondaryTitles: [
      ...new Set([manga.name, ...(manga.altNames ?? [])].map((title) => title.trim())),
    ]
      .filter((title) => title !== "" && title !== primaryTitle)
      .map((title) => Application.decodeHTMLEntities(title)),
    thumbnailUrl: parseThumbnailUrl(manga.thumbnail),
    synopsis: Application.decodeHTMLEntities(
      (manga.description ?? "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, "")
        .trim(),
    ),
    author,
    artist: author,
    status: /releasing|ongoing/.test(status)
      ? "Ongoing"
      : /finished|completed/.test(status)
        ? "Completed"
        : status.includes("hiatus")
          ? "Hiatus"
          : status.includes("cancel")
            ? "Cancelled"
            : "Unknown",
    contentRating: genres.some((genre) => ["adult", "hentai", "smut", "yaoi"].includes(genre))
      ? ContentRating.ADULT
      : genres.some((genre) => ["ecchi", "mature"].includes(genre))
        ? ContentRating.MATURE
        : ContentRating.EVERYONE,
    tagGroups: tags.length > 0 ? [{ id: "genres", title: "Genres", tags }] : [],
    isWebtoon:
      /^(?:manhwa|manhua)$/i.test(manga.type ?? "") || genres.includes("format:long_strip"),
  };
}

export function parseChapters(body: string): ParsedChapter[] {
  const { manga, episodeInfos } = parseResponse<ChaptersData>(body);
  if (!manga) throw new Error("No manga found in the chapter list");

  return (manga.availableChaptersDetail?.sub ?? [])
    .map((number) => {
      const info = episodeInfos?.find((episode) => String(episode.episodeIdNum) === number);
      // Notes such as "[S2] ep. 12 - Title" have a title only after the number
      const title = (info?.notes ?? "")
        .trim()
        .replace(/^\[[^\]]*\]\s*/, "")
        .replace(/^ep\.?\s*\d+(?:\.\d+)?\s*-?\s*/i, "")
        .trim();
      return {
        chapterId: number,
        title: /[a-z]/i.test(title) ? Application.decodeHTMLEntities(title) : "",
        chapNum: parseFloat(number) || 0,
        volume: 0,
        langCode: "en",
        publishDate: info?.uploadDates?.sub ? new Date(info.uploadDates.sub) : undefined,
      };
    })
    .sort((a, b) => a.chapNum - b.chapNum)
    .map((chapter, sortingIndex) => ({ ...chapter, sortingIndex }));
}

export function parsePages(body: string): string[] {
  const servers = (parseResponse<PagesData>(body).chaptersForRead?.edges ?? []).map((edge) => ({
    ...edge,
    urls: (edge.pictureUrls ?? []).flatMap(
      (picture) => (typeof picture === "string" ? picture : picture.url) || [],
    ),
  }));
  // The website's own server is preferred, as the others are mirrors that are often offline
  const server =
    servers.find(({ streamerId, urls }) => streamerId === "allanime" && urls.length > 0) ??
    servers.find(
      ({ pictureUrlHead, urls }) =>
        urls.length > 0 && (pictureUrlHead || urls.some((url) => /^https?:/.test(url))),
    ) ??
    servers.find(({ urls }) => urls.length > 0);
  if (!server) throw new Error("No pages found for this chapter");

  const head = (server.pictureUrlHead || IMAGE_SERVER).replace(/\/$/, "");
  const host = /^https?:/.test(head) ? head : `https://${head}`;
  const quality = getImageQuality();
  return server.urls.map((path) => {
    const url = /^https?:/.test(path) ? path : `${host}/${path.replace(/^\//, "")}`;
    if (quality === "original") return url;
    // The resizing server takes the image's address without its scheme
    const address = url.replace(/^https?:\/\/|#.*$/g, "");
    return `${IMAGE_CDN}/${address}${address.includes("?") ? "&" : "?"}w=${quality}`;
  });
}
