/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

import { CloudflareError, type Chapter, type Request } from "@paperback/types";

import { AllMangaAdvancedSearchForm } from "../../src/AllManga/forms/search";
import { AllMangaSettingsForm } from "../../src/AllManga/forms/settings";
import type { MangaDetail } from "../../src/AllManga/models";
import { dateFromParts, parseMangaDetails, parsePageUrls } from "../../src/AllManga/parsers";
import { SAFE_ID, unsafeIds } from "./helpers/ids";

// The site's dates are UTC, which only shows away from UTC.
process.env.TZ = "America/New_York";

const page = "images133/gyybhSytWofr4wyGp/353/sub_1797603359/1.webp";
const pageUrl = `https://ytimgf.youtube-anime.com/${page}`;
const own = { streamerId: "allanime", pictureUrlHead: null, pictureUrls: [{ num: 1, url: page }] };
const failure = (message: string) => ({ errors: [{ message }], data: { chaptersForRead: null } });
const chapter = {
  chapterId: "353",
  sourceManga: { mangaId: "gyybhSytWofr4wyGp" },
} as unknown as Chapter;

interface WebView {
  source: { html: string; baseUrl: string };
}

// Answers each request in turn, repeating the last answer, and records what the source did.
const answerWith = (answers: unknown[], webViewResult = "") => {
  const requests: Request[] = [];
  const sleeps: number[] = [];
  const webViews: WebView[] = [];
  Object.assign(globalThis, {
    Application: {
      Selector: () => "selector",
      getState: () => undefined,
      getDefaultUserAgent: async () => "test",
      decodeHTMLEntities: (value: string) => value,
      arrayBufferToUTF8String: (body: string) => body,
      scheduleRequest: async (request: Request) => {
        requests.push(request);
        const answer = answers[requests.length - 1] ?? answers.at(-1);
        if (answer instanceof Error) throw answer;
        if (typeof answer === "number") return [{ status: answer, headers: {} }, "error page"];
        return [
          { status: 200, headers: {} },
          typeof answer === "string" ? answer : JSON.stringify(answer),
        ];
      },
      sleep: async (seconds: number) => {
        sleeps.push(seconds);
      },
      executeInWebView: async (webView: WebView) => {
        webViews.push(webView);
        return { result: webViewResult, storage: { cookies: [] } };
      },
    },
  });
  return { requests, sleeps, webViews };
};
// The source reads its cookie store as it loads, so the app has to exist first.
answerWith([]);
const { AllManga } = await import("../../src/AllManga/main");
const pagesOf = async () => {
  const details = await AllManga.getChapterDetails(chapter);
  return "pages" in details ? details.pages : undefined;
};
const sent = (request: Request | undefined) =>
  JSON.parse(request?.body as string) as { query: string; variables: Record<string, unknown> };

void test("a chapter's pages come from one API request, with no page of the site loaded", async () => {
  const { requests, webViews } = answerWith([{ data: { chaptersForRead: { edges: [own] } } }]);
  assert.deepEqual(await pagesOf(), [pageUrl]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "https://api.mkissa.net/api");
  assert.match(sent(requests[0]).query, /chaptersForRead/);
  assert.deepEqual(sent(requests[0]).variables, {
    mangaId: "gyybhSytWofr4wyGp",
    translationType: "sub",
    chapterString: "353",
    limit: 10,
  });
  assert.equal(webViews.length, 0);
});

void test("a human check is left to the site's own page, entered where Cloudflare has a copy", async () => {
  const html = `<html><head></head><body><script>
    const k = "__p" + "in"; Object.defineProperty(window, k, { value: JSON.parse });
  </script></body></html>`;
  const { requests, sleeps, webViews } = answerWith(
    [failure("NEED_CAPTCHA"), html],
    JSON.stringify({ data: { chapterPages: { edges: [own] } } }),
  );
  assert.deepEqual(await pagesOf(), [pageUrl]);
  assert.deepEqual(
    requests.map((request) => request.url),
    ["https://api.mkissa.net/api", "https://mkissa.to/manga"],
  );
  assert.deepEqual(sleeps, []);
  assert.equal(webViews[0]?.source.baseUrl, "https://mkissa.to/manga");
  assert.match(webViews[0]?.source.html ?? "", /"\/manga\/gyybhSytWofr4wyGp\/chapter-353-sub"/);
  assert.match(webViews[0]?.source.html ?? "", /defineProperty\(window, "__pin"/);
  assert.doesNotMatch(webViews[0]?.source.html ?? "", /fetch\(location\.href\)/);
});

void test("the web view loads the site's page itself when the request for it fails", async () => {
  for (const failed of [522, new Error("The request timed out.")]) {
    const { webViews } = answerWith(
      [failure("NEED_CAPTCHA"), failed],
      JSON.stringify({ chapterPages: { edges: [own] } }),
    );
    assert.deepEqual(await pagesOf(), [pageUrl]);
    assert.equal(webViews[0]?.source.baseUrl, "https://mkissa.to/manga");
    assert.match(webViews[0]?.source.html ?? "", /fetch\(location\.href\)/);
    assert.doesNotMatch(webViews[0]?.source.html ?? "", /error page/);
  }
});

void test("a Cloudflare challenge on the site's page is left to the app", async () => {
  const challenge = new CloudflareError({ url: "https://mkissa.to/manga", method: "GET" });
  const { webViews } = answerWith([failure("NEED_CAPTCHA"), challenge]);
  await assert.rejects(AllManga.getChapterDetails(chapter), (error) => error === challenge);
  assert.equal(webViews.length, 0);
});

void test("a human check the page cannot pass ends in a readable error", async () => {
  answerWith([failure("NEED_CAPTCHA"), "<html></html>"]);
  await assert.rejects(AllManga.getChapterDetails(chapter), /asking for a human check/);
});

void test("every request waits as long as the API asks, up to a limit", async () => {
  const limited = failure("Too many requests, please try again in 2 seconds.");
  const list = { data: { mangas: { edges: [] } } };
  const search = answerWith([limited, limited, list]);
  assert.deepEqual((await AllManga.getSearchResults({ title: "x" }, undefined)).items, []);
  assert.deepEqual(search.sleeps, [2, 2]);

  const stuck = answerWith([limited]);
  await assert.rejects(AllManga.getSearchResults({ title: "x" }, undefined), /Too many requests/);
  assert.equal(stuck.requests.length, 6);
});

void test("any other API error is reported at once", async () => {
  const { requests, webViews } = answerWith([failure("Cannot query field")]);
  await assert.rejects(AllManga.getChapterDetails(chapter), /Cannot query field/);
  assert.equal(requests.length, 1);
  assert.equal(webViews.length, 0);
});

void test("the site's own server is chosen over mirrors, which are often dead", () => {
  const dead = {
    streamerId: "mangalife",
    pictureUrlHead: "scans.example",
    pictureUrls: ["1.png"],
  };
  const mirror = { streamerId: "weebcent", pictureUrls: [{ url: "https://hot.example/1.png" }] };
  assert.deepEqual(parsePageUrls([dead, mirror, own], "original"), [pageUrl]);
  assert.deepEqual(parsePageUrls([own], "800"), [
    `https://wp.youtube-anime.com/ytimgf.youtube-anime.com/${page}?w=800`,
  ]);
  assert.deepEqual(parsePageUrls([mirror], "original"), ["https://hot.example/1.png"]);
  const signed = { streamerId: "weebcent", pictureUrls: ["https://hot.example/1.png?key=a"] };
  assert.deepEqual(parsePageUrls([signed], "480"), [
    "https://wp.youtube-anime.com/hot.example/1.png?key=a&w=480",
  ]);
  assert.deepEqual(parsePageUrls([], "original"), []);
});

const detail: MangaDetail = {
  _id: "a",
  name: "A",
  authors: ["Kobayashi Keyaki", "Hirukuma"],
  genres: ["Slice of Life"],
  tags: ["format:long_strip", "Boys Love", "theme:boys_love", "College life", "Girls' Work!"],
};

void test("a tag is shown by name and searches for exactly what the site calls it", async () => {
  const tags = parseMangaDetails("a", detail).mangaInfo.tagGroups?.[0]?.tags ?? [];
  assert.deepEqual(
    tags.map((tag) => tag.title),
    ["Slice of Life", "Long Strip", "Boys Love", "College life", "Girls' Work!"],
  );
  for (const { id } of tags) assert.match(id, SAFE_ID);

  const { requests } = answerWith([{ data: { mangas: { edges: [] } } }]);
  const genres = Object.fromEntries(tags.map((tag) => [tag.id, "included" as const]));
  await AllManga.getSearchResults({ title: "", metadata: { genres } }, undefined);
  const { search } = sent(requests[0]).variables as { search: Record<string, unknown> };
  assert.deepEqual(search.genres, ["Slice of Life"]);
  assert.deepEqual(search.tags, ["format:long_strip", "Boys Love", "College life", "Girls' Work!"]);
});

void test("details carry every author and open long strips as webtoons", () => {
  const info = (extra: Partial<MangaDetail>) =>
    parseMangaDetails("a", { ...detail, ...extra }).mangaInfo;
  assert.equal(info({}).author, "Kobayashi Keyaki, Hirukuma");
  assert.equal(info({ authors: [] }).author, undefined);
  assert.equal(info({}).isWebtoon, true);
  assert.equal(info({ tags: [], type: "Manhwa" }).isWebtoon, true);
  assert.equal(info({ tags: [], type: "Manga" }).isWebtoon, false);
  assert.equal(info({ tags: null, type: null }).isWebtoon, false);
});

void test("update times are read as UTC, with months counted from zero", () => {
  const parts = { year: 2026, month: 11, date: 22, hour: 21, minute: 5, second: 10 };
  assert.equal(dateFromParts(parts)?.toISOString(), "2026-12-22T21:05:10.000Z");
  assert.equal(dateFromParts(null), undefined);
});

void test("the forms use only ids the device accepts", () => {
  answerWith([]);
  assert.deepEqual(unsafeIds(new AllMangaSettingsForm().getSections()), []);
  assert.deepEqual(unsafeIds(new AllMangaAdvancedSearchForm({ title: "" }).getSections()), []);
});
