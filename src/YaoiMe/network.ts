/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  BasicRateLimiter,
  CloudflareError,
  PaperbackInterceptor,
  URL,
  type Request,
  type Response,
} from "@paperback/types";
import * as cheerio from "cheerio";

import { getPreferences, getSectionOrder, getVisibleSections } from "./forms";
import {
  CONTENT_RATING_OPTIONS,
  DOMAIN,
  MAX_HIDDEN,
  SECTIONS,
  TYPE_OPTIONS,
  UNUSED_HOME_ROWS,
  type ReaderChapter,
  type SearchMetadata,
} from "./models";
import { fromTagId } from "./parsers";
import { signPath } from "./utils";

// Covers and pages have no file extension, so the shared limiter does not know them for images.
const IMAGE_REGEX = /\/i\/[a-z]\//;

export class YaoiMeRateLimiter extends BasicRateLimiter {
  override async interceptRequest(request: Request): Promise<Request> {
    return IMAGE_REGEX.test(request.url) ? request : super.interceptRequest(request);
  }
}

export class YaoiMeInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    return {
      ...request,
      headers: {
        ...request.headers,
        accept:
          request.headers?.accept ??
          (IMAGE_REGEX.test(request.url)
            ? "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8"
            : "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8"),
        "accept-language": "en-US,en;q=0.8",
        referer: request.headers?.referer ?? `${DOMAIN}/`,
        "user-agent": await Application.getDefaultUserAgent(),
      },
    };
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    // The body is only sniffed on the statuses a challenge is served with, so an ordinary page that
    // happens to mention a Turnstile key can never send a cleared session back into the challenge.
    const challengeStatus = response.status === 403 || response.status === 503;
    const contentType = response.headers?.["content-type"] ?? "";
    const body =
      challengeStatus && contentType.includes("text/html")
        ? Application.arrayBufferToUTF8String(data)
        : "";
    if (
      response.headers?.["cf-mitigated"] === "challenge" ||
      /(?:Just a moment|cf-chl-|_cf_chl_opt|siteKey.{0,16}0x4)/i.test(body)
    ) {
      throw new CloudflareError({
        // The check cannot be passed on an API address, only on a page.
        url: request.url.startsWith(`${DOMAIN}/api/`) ? DOMAIN : request.url,
        method: request.method ?? "GET",
        headers: { "user-agent": await Application.getDefaultUserAgent() },
      });
    }
    return data;
  }
}

const unselected = (options: { id: string }[], selected: string[]): string[] =>
  options.map(({ id }) => id).filter((id) => !selected.includes(id));

// The site reads its settings from this cookie. It goes into the cookie jar beside the clearance the
// cookie store adds: a cookie header would replace that jar and every request be challenged again.
const settingsCookie = (overrides: Record<string, string[]> = {}): string => {
  const preferences = getPreferences();
  return encodeURIComponent(
    JSON.stringify({
      chapterLangs: preferences.chapterLanguages,
      hiddenRatings: unselected(CONTENT_RATING_OPTIONS, preferences.contentRatings),
      hiddenTags: [...preferences.hiddenGenres.map(fromTagId), ...preferences.hiddenTags]
        .map((name) => name.toLowerCase())
        .slice(0, MAX_HIDDEN),
      hiddenTypes: unselected(TYPE_OPTIONS, preferences.contentTypes),
      officialOnly: preferences.officialOnly,
      titleLang: preferences.titleLanguage,
      ...overrides,
    }),
  );
};

const fetchDocument = async (
  url: string,
  overrides?: Record<string, string[]>,
): Promise<cheerio.CheerioAPI> => {
  const [response, buffer] = await Application.scheduleRequest({
    url,
    method: "GET",
    cookies: { "yf.adult": "1", "yf.settings": settingsCookie(overrides) },
  });
  if (response.status === 404) throw new Error(`Content not found: ${url}`);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Request failed with status ${response.status}: ${url}`);
  }
  return cheerio.load(Application.arrayBufferToUTF8String(buffer));
};

const values = (state: SearchMetadata["genres"], selected: "included" | "excluded"): string[] =>
  Object.entries(state ?? {})
    .filter(([, value]) => value === selected)
    .map(([id]) => fromTagId(id));

// The site's address takes one type and one rating, and a list there filters nothing. Several are
// asked for through the settings cookie instead, as the rest being hidden.
const single = (selected: string[] = []) => (selected.length === 1 ? selected : undefined);
const hiddenByChoice = (options: { id: string }[], selected: string[] = []) =>
  selected.length > 1 ? unselected(options, selected) : [];

export const browseUrl = (
  page: number,
  query: string,
  metadata: SearchMetadata,
  sortingId: string,
): string => {
  const [sort, dir] = sortingId.split("-");
  const url = new URL(`${DOMAIN}/browse`)
    .setQueryItem("page", String(page))
    .setQueryItem("sort", sort);
  const entries: [string, string | string[] | undefined][] = [
    ["dir", dir],
    ["q", query.trim() || undefined],
    ["anime", metadata.anime ? "1" : undefined],
    ["langs", metadata.languages],
    ["genre", values(metadata.genres, "included")],
    ["without", values(metadata.genres, "excluded")],
    ["tags", values(metadata.tags, "included")],
    ["withoutTags", values(metadata.tags, "excluded")],
    ["author", metadata.author],
    ["artist", metadata.artist],
    ["publisher", metadata.publisher],
    ["type", single(metadata.types)],
    ["status", metadata.statuses],
    ["content", single(metadata.ratings)],
    ["demographic", metadata.demographics],
    ["yearFrom", metadata.yearFrom],
    ["yearTo", metadata.yearTo],
    ["minChapters", metadata.minChapters],
    ["maxChapters", metadata.maxChapters],
    ["minPages", metadata.minPages],
    ["minRating", metadata.minRating],
    ["maxRating", metadata.maxRating],
    ["updatedWithin", metadata.updatedWithin],
    ["licensed", metadata.licensed ? "1" : undefined],
  ];
  for (const [key, value] of entries) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    url.setQueryItem(key, Array.isArray(value) ? value.join(",") : value);
  }
  return url.toString();
};

// A search says all of its own filters, so what the settings hide must not narrow it again.
const browseSettings = ({ languages = [], ratings, types }: SearchMetadata = {}) => ({
  chapterLangs: languages,
  hiddenRatings: hiddenByChoice(CONTENT_RATING_OPTIONS, ratings),
  hiddenTags: [],
  hiddenTypes: hiddenByChoice(TYPE_OPTIONS, types),
});

export const fetchFiltersPage = (): Promise<cheerio.CheerioAPI> =>
  fetchDocument(`${DOMAIN}/browse`, browseSettings());

export const fetchDiscoverPage = (section: string, page: number): Promise<cheerio.CheerioAPI> =>
  fetchDocument(
    new URL(`${DOMAIN}/discover/${section}`).setQueryItem("page", String(page)).toString(),
  );

// The rows wanted, in order, then the rest with a minus, which the site leaves out of the page.
export const fetchHomePage = (): Promise<cheerio.CheerioAPI> => {
  const visible = getVisibleSections();
  const rows = getSectionOrder().filter((id) => id !== SECTIONS.GENRES);
  return fetchDocument(`${DOMAIN}/`, {
    home: [
      ...rows.filter((id) => visible.includes(id)),
      ...[...rows.filter((id) => !visible.includes(id)), ...UNUSED_HOME_ROWS].map((id) => `-${id}`),
    ],
  });
};

export const fetchBrowsePage = (
  page: number,
  query: string,
  metadata: SearchMetadata,
  sortingId: string,
): Promise<cheerio.CheerioAPI> =>
  fetchDocument(browseUrl(page, query, metadata, sortingId), browseSettings(metadata));

export const fetchSeriesPage = (mangaId: string): Promise<cheerio.CheerioAPI> =>
  fetchDocument(`${DOMAIN}${mangaId}`);

export const fetchReaderChapter = async (chapterId: string): Promise<ReaderChapter> => {
  const [, , series, chapter] = chapterId.split("/");
  const path = `/api/reader/chapter?s=${series}&c=${chapter}`;
  const time = String(Date.now());
  const [response, buffer] = await Application.scheduleRequest({
    url: `${DOMAIN}${path}`,
    method: "GET",
    headers: {
      accept: "application/json",
      "x-yf-t": time,
      "x-yf-s": await signPath(path, time),
    },
  });
  let body: { chapter?: ReaderChapter; error?: string };
  try {
    body = JSON.parse(Application.arrayBufferToUTF8String(buffer)) as typeof body;
  } catch {
    body = {};
  }
  if (!body.chapter) {
    // The site says in words why it refuses a chapter.
    throw new Error(
      `yaoi.me did not open this chapter: ${body.error ?? `status ${response.status}`}`,
    );
  }
  return body.chapter;
};
