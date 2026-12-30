/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  CloudflareError,
  PaperbackInterceptor,
  URL,
  type Request,
  type Response,
} from "@paperback/types";
import * as cheerio from "cheerio";

import {
  BASE_URL,
  IMAGE_URL,
  LISTS,
  type Card,
  type CardList,
  type ChaptersResponse,
  type LatestResponse,
  type ListId,
  type SiteTag,
  type UpdatesResponse,
} from "./models";
import { parseDetailedTags } from "./parsers";
import { stitchSlices } from "./utils";

export class ToonkotsuInterceptor extends PaperbackInterceptor {
  private drawing: Promise<void> = Promise.resolve();

  override async interceptRequest(request: Request): Promise<Request> {
    return {
      ...request,
      headers: {
        ...request.headers,
        referer: `${BASE_URL}/`,
        "user-agent": await Application.getDefaultUserAgent(),
      },
    };
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    const header = (name: string) =>
      Object.entries(response.headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? "";
    if (header("cf-mitigated").toLowerCase() === "challenge") {
      // The API answers in JSON and cannot show the challenge; solving it on the site clears it.
      throw new CloudflareError({
        url: `${BASE_URL}/`,
        method: "GET",
        headers: { "user-agent": await Application.getDefaultUserAgent() },
      });
    }
    // A tall page comes as an SVG of stacked slices, which the reader cannot decode.
    // A hidden upload's pages are counted with bodiless HEAD requests.
    if (
      request.url.includes("/api/page/") &&
      data.byteLength > 0 &&
      (response.mimeType ?? header("content-type")).includes("svg")
    ) {
      // A chapter can be over a hundred tall pages, and the reader asks for many at once. Each holds
      // its whole bitmap while drawn, and together they ran the app out of memory: one at a time.
      const page = this.drawing.then(() => stitchSlices(Application.arrayBufferToUTF8String(data)));
      const done = () => undefined;
      this.drawing = page.then(done, done);
      return page;
    }
    return data;
  }
}

type Params = Record<string, string | number | undefined>;

const apiUrl = (path: string, params: Params = {}) => {
  const url = new URL(BASE_URL).setPath(path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") url.setQueryItem(key, String(value));
  }
  return url.toString();
};

// Without the cookie the site answers a page with a script that sets it and reloads; the API
// does not ask for it.
const PAGE = { headers: { accept: "text/html" }, cookies: { tkv: "1" } };

const fetchText = async (
  url: string,
  request: Pick<Request, "headers" | "cookies"> = {},
): Promise<string> => {
  const [response, buffer] = await Application.scheduleRequest({ url, method: "GET", ...request });
  if (response.status === 404) throw new Error(`Toonkotsu has no such page: ${url}`);
  if (response.status !== 200) {
    throw new Error(`Toonkotsu answered ${response.status} for ${url}`);
  }
  return Application.arrayBufferToUTF8String(buffer);
};

const fetchJson = async <T>(url: string): Promise<T> => {
  const text = await fetchText(url, { headers: { accept: "application/json" } });
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new Error(`Toonkotsu sent an unreadable answer for ${url}`, { cause: error });
  }
};

export const fetchBrowse = (params: Params): Promise<CardList> =>
  fetchJson(apiUrl("/api/browse", params));

// The listed paths carry their own query; the rankings also take a page and an origin.
export const fetchList = (list: ListId, params: Params = {}): Promise<CardList> => {
  const [path, query = ""] = LISTS[list].split("?");
  const [key = "", value = ""] = query.split("=");
  return fetchJson(apiUrl(path ?? "", { [key]: value, ...params }));
};

export const fetchLatest = (page: number): Promise<LatestResponse> =>
  fetchJson(apiUrl("/api/latest", { page }));

const fetchUpdates = (ids: string[]): Promise<UpdatesResponse> =>
  fetchJson(apiUrl("/api/updates", { ids: ids.join(","), langs: "en" }));

// Browse and most rankings give a chapter count, not the newest chapter; the site asks for those
// in one batch per page.
export const withLatest = async (cards: Card[]): Promise<Card[]> => {
  const ids = cards.filter((card) => !card.latest).map((card) => card.id);
  if (!ids.length) return cards;
  const { updates = [] } = await fetchUpdates(ids);
  const latest = new Map(
    updates.map(({ mangaId, chapterId, label, date }) => [mangaId, { id: chapterId, label, date }]),
  );
  return cards.map((card) => (card.latest ? card : { ...card, latest: latest.get(card.id) }));
};

export const fetchChapters = (mangaId: string): Promise<ChaptersResponse> =>
  fetchJson(apiUrl(`/api/chapters/${mangaId}`));

export const fetchCovers = (mangaId: string): Promise<{ covers?: { file: string }[] }> =>
  fetchJson(apiUrl(`/api/covers/${mangaId}`));

export const fetchTags = async (): Promise<SiteTag[]> =>
  (await fetchJson<{ tags?: SiteTag[] }>(apiUrl("/api/tags"))).tags ?? [];

// The site lists some publishers twice.
export const fetchPublishers = async (): Promise<string[]> =>
  [
    ...new Set(
      (
        (await fetchJson<{ publishers?: { name: string }[] }>(apiUrl("/api/publishers")))
          .publishers ?? []
      ).map(({ name }) => name),
    ),
  ].sort((a, b) => a.localeCompare(b));

export const fetchGroups = async (): Promise<string[]> =>
  ((await fetchJson<{ groups?: { name: string }[] }>(apiUrl("/api/groups"))).groups ?? [])
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b));

// The title page's React payload carries everything the page shows.
export const fetchTitlePayload = (mangaId: string): Promise<string> =>
  fetchText(apiUrl(`/manga/${mangaId}`, { _rsc: "1" }), { ...PAGE, headers: { rsc: "1" } });

// No endpoint lists the detailed tags; each kind's page shows them as chips.
export const fetchDetailedTags = async (kind: { id: number; slug: string }) =>
  parseDetailedTags(cheerio.load(await fetchText(apiUrl(`/tags/${kind.id}-${kind.slug}`), PAGE)));

// A previous site's id redirects from `/title/{id}` to the title's current page.
export const resolveTitleId = async (oldId: string): Promise<string> => {
  const [response] = await Application.scheduleRequest({
    url: `${BASE_URL}/title/${oldId}`,
    method: "GET",
    ...PAGE,
  });
  const location = Object.entries(response.headers).find(
    ([key]) => key.toLowerCase() === "location",
  )?.[1];
  const id = /\/manga\/([0-9a-z]+)/.exec(location ?? response.url)?.[1];
  if (!id) throw new Error(`Toonkotsu no longer lists the title ${oldId}`);
  return id;
};

export const pageUrl = (chapterId: string, index: number, direct = false) =>
  `${IMAGE_URL}/api/page/${chapterId}/data/${index}${direct ? "?r=1" : ""}`;

// Some networks cannot resolve the redirect's CDN host. The site retries with ?r=1.
export const needsDirectPages = async (chapterId: string): Promise<boolean> => {
  try {
    const [response] = await Application.scheduleRequest({
      url: pageUrl(chapterId, 0),
      method: "HEAD",
    });
    return response.status >= 400 && !response.url.startsWith(IMAGE_URL);
  } catch (error) {
    if (error instanceof CloudflareError) throw error;
    return true;
  }
};

const MOST_PAGES = 2000;

// The image host answers 404 past an upload's last page. A hidden upload usually has as many
// pages as its chapter's listed one, so the first round asks around that; one with no first
// page is no longer stored. Each later round asks several pages at once.
export const countPages = async (
  chapterId: string,
  guess: number,
  direct = false,
): Promise<number> => {
  const exists = async (index: number) => {
    const [response] = await Application.scheduleRequest({
      url: pageUrl(chapterId, index, direct),
      method: "HEAD",
    });
    return !(response.status === 404 && response.url.startsWith(IMAGE_URL));
  };
  const start = Math.max(1, guess);
  const [first, last, past] = await Promise.all([exists(0), exists(start - 1), exists(start)]);
  if (!first) return 0;
  if (last && !past) return start;
  // The highest page known to exist and the lowest known not to.
  let low = last ? start : 0;
  let high = last ? MOST_PAGES : start - 1;
  while (high - low > 1) {
    const step = Math.max(1, Math.ceil((high - low) / 8));
    const asked: number[] = [];
    for (let index = low + step; index < high; index += step) asked.push(index);
    const found = await Promise.all(asked.map(exists));
    asked.forEach((index, position) => {
      if (found[position]) low = Math.max(low, index);
      else high = Math.min(high, index);
    });
  }
  return low + 1;
};
