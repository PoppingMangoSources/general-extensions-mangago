// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ContentRating, type MangaInfo, type Tag } from "@paperback/types";
import * as cheerio from "cheerio";

import { getDefaultGenres, getHideAdultNovels } from "./forms";
import {
  ADULT_GENRES,
  API_URL,
  DOMAIN,
  MATURE_GENRES,
  NON_GENRES,
  type ChapterResponse,
  type GenresResponse,
  type GenreStates,
  type Novel,
  type NovelListResponse,
  type NovelResponse,
  type ParsedChapter,
  type ParsedNovel,
  type SourceChapterResponse,
  type SourceChaptersResponse,
  type SourcesResponse,
} from "./models";

// The app rejects IDs with characters outside this set, and genres such as "r*pe" have them
export function toGenreId(genre: string): string {
  return genre
    .toLowerCase()
    .replace(/[^a-zA-Z0-9._\-@()[\]?#+=/&:]/gu, (char) =>
      encodeURIComponent(char).replace(/^[!'*~]$/, `%${char.charCodeAt(0).toString(16)}`),
    );
}

export function filterGenres(genres: GenreStates, state: "included" | "excluded"): string[] {
  return Object.entries(genres)
    .filter((entry) => entry[1] === state)
    .map(([id]) => decodeURIComponent(id));
}

export function parseContentRating(genres: string[]): ContentRating {
  const adultGenres = genres.filter((genre) => ADULT_GENRES.includes(genre.toLowerCase()));
  if (adultGenres.length === 0) return ContentRating.EVERYONE;

  return adultGenres.every((genre) => MATURE_GENRES.includes(genre.toLowerCase()))
    ? ContentRating.MATURE
    : ContentRating.ADULT;
}

function parseNovelGenres(novel: Novel): string[] {
  const genres = (novel.genres ?? "").split(",").map((genre) => genre.trim());

  return genres.filter(
    (genre, index) =>
      genre !== "" &&
      !NON_GENRES.includes(genre.toLowerCase()) &&
      genres.findIndex((other) => other.toLowerCase() === genre.toLowerCase()) === index,
  );
}

function parseCoverUrl(novel: Novel): string {
  const cover = novel.cover_url || `${API_URL}/${novel.id}/cover`;
  return cover.startsWith("/") ? `${DOMAIN}${cover}` : cover;
}

// "Chapter 2 - 2: The Joy of Being" has the number 2 and the title "The Joy of Being"
function parseChapterName(name: string): { chapNum: number | undefined; title: string } {
  const match = /^chapter\s+(\d+(?:\.\d+)?)\s*[-:–.]?\s*/i.exec(name);
  const number = match?.[1];
  const title = name.slice(match?.[0].length ?? 0);
  const repeated = /^(\d+(?:\.\d+)?)\s*[-:–.]\s*/.exec(title);

  return {
    chapNum: number ? Number(number) : undefined,
    // Some titles only repeat the number
    title: /^[\d.]+$/.test(title)
      ? ""
      : repeated && repeated[1] === number
        ? title.slice(repeated[0].length)
        : title,
  };
}

export function parseNovelList(body: string): { novels: ParsedNovel[]; hasNextPage: boolean } {
  const { novels, pagination } = JSON.parse(body) as NovelListResponse;

  return {
    novels: novels.map((novel) => {
      if (!novel.id || !novel.title) throw new Error("Novel without an ID or title in the list");

      const genres = parseNovelGenres(novel);
      const chapterCount = Number(novel.total_chapters) || 0;
      // The latest release is sometimes a time, such as "9 hours ago", instead of a chapter
      const latestChapter = /\b(?:chapter|ch)\b\.?\s*#?(\d+(?:\.\d+)?)/i.exec(
        novel.latest_release ?? "",
      )?.[1];

      return {
        mangaId: novel.id,
        title: novel.title,
        imageUrl: parseCoverUrl(novel),
        subtitle:
          [
            latestChapter ? `Ch. ${latestChapter}` : chapterCount && `${chapterCount} Chapters`,
            novel.rating && `★ ${novel.rating.toFixed(1)}`,
          ]
            .filter(Boolean)
            .join(" • ") || undefined,
        contentRating: parseContentRating(genres),
        genres,
        summary: novel.description ?? "",
        chapterCount,
        publishDate: novel.updated_at ? new Date(novel.updated_at) : undefined,
      };
    }),
    hasNextPage: pagination?.has_next ?? false,
  };
}

// The website doesn't filter its feeds, so the settings are applied here
export function parseFeed(body: string): ParsedNovel[] {
  const defaultGenres = getDefaultGenres();
  const included = filterGenres(defaultGenres, "included");
  const excluded = filterGenres(defaultGenres, "excluded");
  if (getHideAdultNovels()) excluded.push(...ADULT_GENRES);

  return parseNovelList(body).novels.filter((novel) => {
    const genres = novel.genres.map((genre) => genre.toLowerCase());
    return (
      included.every((genre) => genres.includes(genre)) &&
      !excluded.some((genre) => genres.includes(genre))
    );
  });
}

export function parseMangaDetails(body: string): MangaInfo {
  const { novel } = JSON.parse(body) as NovelResponse;

  if (!novel.title) throw new Error("No title found in the novel details");

  const genres = parseNovelGenres(novel);
  return {
    primaryTitle: novel.title,
    secondaryTitles: novel.associated_names ?? [],
    thumbnailUrl: parseCoverUrl(novel),
    synopsis: novel.description ?? "",
    author: novel.author && novel.author !== "Unknown" ? novel.author : undefined,
    status: novel.release_status || undefined,
    rating: novel.rating ? novel.rating / 5 : undefined,
    contentRating: parseContentRating(genres),
    contentType: "novel",
    tagGroups: [
      {
        id: "genres",
        title: "Genres",
        tags: genres.map((genre) => ({ id: toGenreId(genre), title: genre })),
      },
    ],
    additionalInfo: novel.rating_count ? { Ratings: String(novel.rating_count) } : undefined,
    shareUrl: `${DOMAIN}/novel?id=${novel.id}`,
  };
}

export function parseChapters(body: string): ParsedChapter[] {
  const { novel } = JSON.parse(body) as NovelResponse;

  // The website numbers the chapters itself when it has no names for them
  const names = novel.chapter_names?.length
    ? novel.chapter_names
    : Array.from({ length: Number(novel.total_chapters) || 0 }, () => "");

  return names.map((name, index) => {
    const { chapNum, title } = parseChapterName(name);
    return {
      // The reader uses the position, even when the name has a different number
      chapterId: String(index + 1),
      chapNum: chapNum ?? index + 1,
      title,
      langCode: "en",
      volume: 0,
    };
  });
}

export function parseSources(body: string): Tag[] {
  const { sources } = JSON.parse(body) as SourcesResponse;
  return sources.map((source) => ({ id: source.id, title: source.label || source.id }));
}

export function parseSourceChapters(body: string): ParsedChapter[] {
  const { chapters } = JSON.parse(body) as SourceChaptersResponse;

  return chapters.map((chapter) => {
    const { chapNum, title } = parseChapterName(chapter.title ?? "");
    return {
      chapterId: String(chapter.number),
      chapNum: chapNum ?? chapter.number,
      title,
      langCode: "en",
      volume: 0,
    };
  });
}

export function parseGenres(body: string): Tag[] {
  const { genres } = JSON.parse(body) as GenresResponse;

  return genres
    .filter((genre) => !NON_GENRES.includes(genre.value.toLowerCase()))
    .map((genre) => ({
      id: toGenreId(genre.value),
      title: genre.label,
    }));
}

export function parseChapterDetails(body: string): string {
  const { chapter } = JSON.parse(body) as ChapterResponse;

  // The website's own copies are plain text
  const $ = cheerio.load("", null, false);
  for (const line of (chapter.content ?? "").split(/\n+/)) {
    if (line.trim()) $.root().append($("<p></p>").text(line.trim()));
  }

  return toXhtml($);
}

export function parseSourceChapterDetails(body: string): string {
  const { content_html } = JSON.parse(body) as SourceChapterResponse;

  const $ = cheerio.load(repairEncoding(content_html ?? ""), null, false);
  $("script, style").remove();
  $("img[src^='/']").each((_, image) => {
    $(image).attr("src", `${DOMAIN}${$(image).attr("src")}`);
  });

  return toXhtml($);
}

function toXhtml($: cheerio.CheerioAPI): string {
  const text = $.root().text();
  if (!text.trim() && $("img").length === 0) throw new Error("No text found for this chapter");
  // Some chapters were saved while the original website asked for a security check
  if (/Security Check Required\s*Please complete the security check/i.test(text)) {
    throw new Error("The website has a security check instead of the text of this chapter");
  }

  // The reader needs XHTML, which closes tags such as <br>
  return `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${$.html({ xml: true })}</body></html>`;
}

// Some sources have UTF-8 text that was read as Latin-1, such as "â€™" instead of "’"
function repairEncoding(text: string): string {
  return text.replace(/[\u0080-\u00ff]+/g, (characters) => {
    const bytes = Uint8Array.from(characters, (character) => character.charCodeAt(0));
    // Text that isn't UTF-8 decodes to undefined in the app, and is kept as it is
    const decoded = Application.arrayBufferToUTF8String(bytes.buffer) as string | undefined;
    return decoded && !decoded.includes("\ufffd") ? decoded : characters;
  });
}
