// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  CloudflareError,
  ContentRating,
  type Chapter,
  type Request,
  type SourceManga,
} from "@paperback/types";
import { decodeHTML } from "entities";

import type { Novel } from "../../src/NovelArchive/models";

const state: Record<string, unknown> = {};
let requests: globalThis.URL[] = [];
let reply: (url: globalThis.URL) => unknown = () => ({});
let head = { status: 200, headers: {} as Record<string, string> };

Object.defineProperty(globalThis, "Application", {
  configurable: true,
  value: {
    getState: (key: string) => state[key],
    setState: (value: unknown, key: string) => {
      state[key] = value;
    },
    decodeHTMLEntities: decodeHTML,
    getDefaultUserAgent: async () => "agent",
    arrayBufferToUTF8String: (buffer: ArrayBuffer) => {
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        return undefined;
      }
    },
    scheduleRequest: async (request: Request) => {
      const url = new globalThis.URL(request.url);
      requests.push(url);
      return [head, new TextEncoder().encode(JSON.stringify(reply(url))).buffer];
    },
    Selector: (target: object, method: string) => ({ target, method }),
  },
});

// The network module reads stored cookies as soon as it loads
const { SearchForm, setDefaultGenres, setHideAdultNovels } =
  await import("../../src/NovelArchive/forms");
const { NovelArchive } = await import("../../src/NovelArchive/main");
const { makeRequest } = await import("../../src/NovelArchive/network");
const {
  parseChapterDetails,
  parseChapters,
  parseGenres,
  parseMangaDetails,
  parseNovelList,
  parseSourceChapterDetails,
  parseSourceChapters,
  toGenreId,
} = await import("../../src/NovelArchive/parsers");

const novel: Novel = {
  id: "abc",
  title: "Example",
  genres: "Fantasy",
  cover_url: "/cover.jpg",
  total_chapters: "226",
  rating: 4.5,
};
const manga: SourceManga = {
  mangaId: "abc",
  mangaInfo: {
    primaryTitle: "Example",
    secondaryTitles: [],
    thumbnailUrl: "https://novelarchive.st/cover.jpg",
    synopsis: "",
    contentRating: ContentRating.EVERYONE,
  },
};
const list = (...novels: Novel[]) => JSON.stringify({ novels });
const details = (fields: Partial<Novel>) => JSON.stringify({ novel: { ...novel, ...fields } });

beforeEach(() => {
  requests = [];
  head = { status: 200, headers: {} };
  setDefaultGenres({});
  setHideAdultNovels(false);
});

void test("only the challenge header means Cloudflare, and other failures keep their status", async () => {
  head = { status: 403, headers: { "cf-mitigated": "challenge" } };
  await assert.rejects(makeRequest({ url: "https://a.b/", method: "GET" }), CloudflareError);
  head = { status: 503, headers: {} };
  await assert.rejects(makeRequest({ url: "https://a.b/", method: "GET" }), /status 503/);
});

void test("cards name the latest chapter, or the total when the release isn't a chapter", () => {
  for (const [release, count, expected] of [
    ["Chapter 134 - 103: This Is Too Much Noise!", "3", "Ch. 134 • ★ 4.5"],
    ["Vol 7 Chapter 38", "5950", "Ch. 38 • ★ 4.5"],
    ["Ch. #12.5", "20", "Ch. 12.5 • ★ 4.5"],
    ["Chapter 0 - Prologue", "1", "Ch. 0 • ★ 4.5"],
    ["9 hours ago", "1766", "1766 Chapters • ★ 4.5"],
    ["Unknown", "226", "226 Chapters • ★ 4.5"],
  ] as const) {
    const { novels } = parseNovelList(
      list({ ...novel, latest_release: release, total_chapters: count }),
    );
    assert.equal(novels[0]?.subtitle, expected);
  }
});

void test("a novel without a title is an error, and one without a cover gets the cover endpoint", () => {
  assert.throws(() => parseNovelList(list({ ...novel, title: "" })), /without an ID or title/);
  assert.equal(
    parseNovelList(list({ ...novel, cover_url: "" })).novels[0]?.imageUrl,
    "https://novelarchive.st/api/novels/abc/cover",
  );
});

void test("details and the genre list share IDs, which keep the punctuation of a genre", () => {
  const genres = ["bl (boys' love)", "r*pe", "slice of life", "50% off~", "love ❤️"];
  const tags = parseMangaDetails(details({ genres: genres.join(","), author: "Unknown" }));
  const options = parseGenres(
    JSON.stringify({ genres: genres.map((value) => ({ value, label: value })) }),
  );

  assert.deepEqual(
    tags.tagGroups?.[0]?.tags.map((tag) => tag.id),
    options.map((tag) => tag.id),
  );
  assert.deepEqual(
    options.map((tag) => decodeURIComponent(tag.id)),
    genres,
  );
  for (const { id } of options) assert.match(id, /^[a-zA-Z0-9._\-@()[\]%?#+=/&:]+$/);
  assert.equal(tags.author, undefined);
});

void test("chapters use the position as ID and the printed number and title", () => {
  const names = [
    "Chapter 0 - Prologue",
    "Chapter 1.5 - Interlude",
    "Chapter 2 - 2: Joy",
    "Chapter 3 - 3",
  ];
  assert.deepEqual(
    parseChapters(details({ chapter_names: names })).map((c) => [c.chapterId, c.chapNum, c.title]),
    [
      ["1", 0, "Prologue"],
      ["2", 1.5, "Interlude"],
      ["3", 2, "Joy"],
      ["4", 3, ""],
    ],
  );
  assert.deepEqual(
    parseChapters(details({ chapter_names: [], total_chapters: "2" })).map((c) => c.chapNum),
    [1, 2],
  );
  assert.deepEqual(
    parseSourceChapters(
      JSON.stringify({ chapters: [{ number: 7, title: "Chapter 5: Start" }, { number: 8 }] }),
    ).map((c) => [c.chapterId, c.chapNum, c.title]),
    [
      ["7", 5, "Start"],
      ["8", 8, ""],
    ],
  );
});

void test("the reader gets XHTML with absolute images and repaired text", () => {
  const html = parseSourceChapterDetails(
    JSON.stringify({
      content_html:
        '<img src="/api/novels/abc/img/page.jpg"><p>Itâ\u0080\u0099s café &amp; 中文</p><script>x</script>',
    }),
  );
  assert.match(html, /<img src="https:\/\/novelarchive\.st\/api\/novels\/abc\/img\/page\.jpg"\/>/);
  assert.match(decodeHTML(html), /It’s café & 中文/);
  assert.doesNotMatch(html, /script/);
  assert.match(
    parseChapterDetails(JSON.stringify({ chapter: { content: "One <3\n\nTwo" } })),
    /<p>One &lt;3<\/p><p>Two<\/p>/,
  );
});

void test("a chapter without text and a saved security check are errors", () => {
  assert.throws(
    () => parseSourceChapterDetails(JSON.stringify({ content_html: "<p><br></p>" })),
    /No text found/,
  );
  assert.throws(
    () =>
      parseChapterDetails(
        JSON.stringify({
          chapter: {
            content:
              "#1438Concluding remarks\nSecurity Check Required\nPlease complete the security check",
          },
        }),
      ),
    /security check/i,
  );
});

void test("Discover sections use the website's feeds in its order and apply the settings", async () => {
  setDefaultGenres({ fantasy: "included", horror: "excluded" });
  setHideAdultNovels(true);
  reply = (url) => ({
    novels: [novel, { ...novel, genres: "Fantasy,Adult" }, { ...novel, genres: "Action" }],
    ...(url.pathname === "/api/novels" ? { pagination: { has_next: true } } : {}),
  });

  const sections = await NovelArchive.getDiscoverSections();
  assert.deepEqual(
    sections.map((section) => section.title),
    [
      "Trending",
      "Popular",
      "Recently Updated",
      "Top Rated",
      "Editor's Choice",
      "Recently Added",
      "Genres",
    ],
  );
  for (const section of sections.slice(0, -1)) {
    const result = await NovelArchive.getDiscoverSectionItems(section, undefined);
    const url = requests.at(-1)!;
    if (url.pathname === "/api/novels") {
      assert.deepEqual(result.metadata, { page: 2 });
      assert.equal(url.searchParams.get("genres_include"), "fantasy");
      assert.match(url.searchParams.get("genres_exclude")!, /^horror,adult,/);
    } else {
      assert.equal(result.metadata, undefined);
      assert.equal(result.items.length, 1);
    }
  }
  assert.deepEqual(
    requests.map((url) => url.pathname + (url.searchParams.get("sort") ?? "")),
    [
      "/api/novels/trending",
      "/api/novelspopular",
      "/api/novels/recently-updated",
      "/api/novelsrating",
      "/api/novels/editors-choice",
      "/api/novels",
    ],
  );
});

void test("the genre section hides adult genres and searches only the tapped genre", async () => {
  setDefaultGenres({ horror: "included" });
  setHideAdultNovels(true);
  reply = () => ({
    genres: [
      { value: "browse", label: "Browse" },
      { value: "adult", label: "Adult" },
      { value: "slice of life", label: "Slice of Life" },
    ],
  });
  const section = (await NovelArchive.getDiscoverSections()).at(-1)!;
  const { items } = await NovelArchive.getDiscoverSectionItems(section, undefined);
  assert.equal(items.length, 1);

  const item = items[0]!;
  assert.ok(item.type === "genresCarouselItem");
  reply = () => ({ novels: [novel], pagination: { has_next: false } });
  const metadata = item.searchQuery.metadata as never;
  await NovelArchive.getSearchResults({ title: "", metadata }, undefined);
  assert.equal(requests.at(-1)?.searchParams.get("genres_include"), "slice of life");
});

void test("search sends every filter, and genres picked in a search replace the defaults", async () => {
  setDefaultGenres({ horror: "included" });
  reply = () => ({ novels: [novel], pagination: { has_next: false } });
  const form = new SearchForm(
    {
      status: "completed",
      source: "mirror",
      genreMatch: "any",
      genres: { [toGenreId("Slice of Life")]: "included", adult: "excluded" },
    },
    [],
    [],
  );
  const result = await NovelArchive.getSearchResults(
    { title: "lord", metadata: form.getSearchQueryMetadata() },
    { page: 2 },
    { id: "chapters", label: "Chapters" },
  );
  assert.deepEqual(Object.fromEntries(requests[0]!.searchParams), {
    page: "2",
    per_page: "30",
    search: "lord",
    fuzzy: "1",
    sort: "chapters",
    status: "completed",
    source: "mirror",
    genre_match: "any",
    genres_include: "slice of life",
    genres_exclude: "adult",
  });
  assert.equal(result.metadata, undefined);

  await NovelArchive.getSearchResults({ title: "" }, undefined);
  assert.deepEqual(Object.fromEntries(requests[1]!.searchParams), {
    page: "1",
    per_page: "30",
    genres_include: "horror",
  });
});

void test("a pasted novel or reader link opens that novel", async () => {
  reply = () => ({ novel });
  for (const link of [
    "https://novelarchive.st/novel?id=abc",
    "https://novelarchive.cc/novel?id=abc",
    "https://novelarchive.st/reader?novel=abc&chapter=3",
    "https://novelarchive.st/reader?chapter=377&novel=abc",
  ]) {
    const result = await NovelArchive.getSearchResults({ title: link }, undefined);
    assert.equal(result.items[0]?.mangaId, "abc");
    assert.equal(requests.at(-1)?.pathname, "/api/novels/abc");
  }
});

void test("chapters of every source are sorted together and open their own copy", async () => {
  reply = (url) => {
    if (url.pathname.endsWith("/sources")) return { sources: [{ id: "mirror", label: "Mirror" }] };
    if (url.pathname.endsWith("/sources/mirror/chapters")) {
      return { chapters: [{ number: 100 }, { number: 2 }] };
    }
    if (url.pathname.includes("/sources/")) return { content_html: "<p>Mirror</p>" };
    if (url.pathname.includes("/chapters/")) return { chapter: { content: "Native" } };
    return { novel: { ...novel, chapter_names: ["Chapter 1 - Start", "Chapter 3 - Next"] } };
  };
  const chapters: Chapter[] = await NovelArchive.getChapters(manga);
  assert.deepEqual(
    chapters.map((c) => [c.chapterId, c.version, c.sortingIndex]),
    [
      ["1", "Novel Archive", 0],
      ["mirror:2", "Mirror", 1],
      ["2", "Novel Archive", 2],
      ["mirror:100", "Mirror", 3],
    ],
  );

  for (const [index, path, text] of [
    [0, "/api/novels/abc/chapters/1", /Native/],
    [1, "/api/novels/abc/sources/mirror/chapters/2", /Mirror/],
  ] as const) {
    const result = await NovelArchive.getChapterDetails(chapters[index]!);
    assert.equal(requests.at(-1)?.pathname, path);
    assert.ok(result.type === "html");
    assert.match(result.html, text);
  }
});
