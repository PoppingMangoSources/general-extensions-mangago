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
  type Response,
  type SourceManga,
} from "@paperback/types";
import { decodeHTML } from "entities";

import type { Novel } from "../../src/NovelArchive/models";
import { interceptorIds, requestApp } from "./helpers/requests";

const state: Record<string, unknown> = {};
let requests: globalThis.URL[] = [];
const sleeps: number[] = [];
let reply: (url: globalThis.URL) => unknown = () => ({});
const OK = { status: 200, headers: {} as Record<string, string>, cookies: [] };
let head = OK;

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
    sleep: async (seconds: number) => {
      sleeps.push(seconds);
    },
    ...requestApp(async (request: Request) => {
      const url = new globalThis.URL(request.url);
      requests.push(url);
      return [
        head as unknown as Response,
        new TextEncoder().encode(JSON.stringify(reply(url))).buffer,
      ];
    }),
  },
});

// The network module reads stored cookies as soon as it loads
const { SearchForm } = await import("../../src/NovelArchive/forms/search");
const { getHideAdultNovels, setDefaultGenres, setHideAdultNovels, setHideMtl } =
  await import("../../src/NovelArchive/forms/settings");
const { NovelArchive } = await import("../../src/NovelArchive/main");
const { mainInterceptor, mainRateLimiter, makeRequest } =
  await import("../../src/NovelArchive/network");
const {
  buildChapterHtml,
  parseChapterDetails,
  parseChapters,
  parseGenres,
  parseMangaDetails,
  parseNovelList,
  parseRelatedNovels,
  parseSourceChapterDetails,
  parseSourceChapters,
  toGenreId,
} = await import("../../src/NovelArchive/parsers");

// The rate limiter is left out, so that only its own test waits
mainInterceptor.registerInterceptor();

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
  head = OK;
  setDefaultGenres({});
  setHideAdultNovels(false);
  setHideMtl(false);
});

void test("only the challenge header means Cloudflare, and other failures keep their status", async () => {
  head = { ...OK, status: 403, headers: { "cf-mitigated": "challenge" } };
  await assert.rejects(makeRequest({ url: "https://a.b/c", method: "GET" }), (error) => {
    assert.ok(error instanceof CloudflareError);
    assert.equal(error.resolutionRequest.url, "https://a.b/c", "the page that shows the challenge");
    return true;
  });
  head = { ...OK, status: 503 };
  await assert.rejects(makeRequest({ url: "https://a.b/", method: "GET" }), /status 503/);
});

void test("the rate limiter stays registered, and lets covers through", async () => {
  await NovelArchive.initialise();
  assert.deepEqual(interceptorIds(), ["rateLimiter", "cookie_store", "interceptor"]);

  for (let i = 0; i < 40; i++)
    await makeRequest({ url: "https://novelarchive.st/api/novels/a/cover", method: "GET" });
  assert.equal(sleeps.length, 0);
  for (let i = 0; i < 20; i++)
    await makeRequest({ url: "https://novelarchive.st/api/novels", method: "GET" });
  assert.equal(sleeps.length, 1, "20 requests fill the 8 seconds");
  mainRateLimiter.unregisterInterceptor();
});

void test("cards name the latest chapter, or the total when the release isn't a chapter", () => {
  for (const [release, count, expected] of [
    ["Chapter 134 - 103: This Is Too Much Noise!", "3", "Ch. 134 • ★ 4.5"],
    ["Vol 7 Chapter 38", "5950", "Ch. 38 • ★ 4.5"],
    ["Ch. #12.5", "20", "Ch. 12.5 • ★ 4.5"],
    ["Chapter 0 - Prologue", "1", "Ch. 0 • ★ 4.5"],
    ["Chapter 1,234: Return", "1300", "Ch. 1234 • ★ 4.5"],
    ["Episode 12", "20", "Ch. 12 • ★ 4.5"],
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

void test("the title page lists what the website says about a novel, and nothing it leaves out", () => {
  const info = (fields: Partial<Novel>) => parseMangaDetails(details(fields)).additionalInfo;
  assert.deepEqual(
    info({
      views_number: 12345,
      rating_count: 12,
      created_at: "2026-08-29T12:00:00.000Z",
      updated_at: "2026-12-20T12:00:00.000Z",
    }),
    {
      Chapters: "226",
      Views: "12.3K",
      Ratings: "12",
      Added: "Aug 29, 2026",
      Updated: "Dec 20, 2026",
    },
  );
  assert.deepEqual(info({ total_chapters: "0", rating_count: 0, updated_at: null }), {});
});

void test("related novels follow the hiding settings and are left out when none remain", async () => {
  const novels = [
    novel,
    { ...novel, id: "adult", genres: "Fantasy, Mature" },
    { ...novel, id: "horror", genres: "Horror" },
    { ...novel, id: "mtl", title: "Example (MTL)" },
  ];
  const related = (type: string, shown = novels) =>
    parseRelatedNovels(JSON.stringify({ type, volume_count: 0, novels: shown }));
  const ids = () =>
    related("related").flatMap((extra) =>
      extra.type === "relation" ? extra.items.map((item) => item.id) : [],
    );

  assert.deepEqual(related("volumes", [novel]), [
    {
      type: "relation",
      id: "related",
      title: "Related",
      items: [
        {
          id: "abc",
          title: "Example",
          imageUrl: "https://novelarchive.st/cover.jpg",
          subtitle: "226 Chapters • ★ 4.5",
        },
      ],
    },
  ]);
  assert.equal(related("related")[0]?.title, "Related Novels");
  assert.deepEqual(ids(), ["abc", "adult", "horror", "mtl"]);
  setHideAdultNovels(true);
  setHideMtl(true);
  // An included default genre narrows browsing, not the novels that belong to a title
  setDefaultGenres({ horror: "excluded", romance: "included" });
  assert.deepEqual(ids(), ["abc"]);
  assert.deepEqual(related("related", novels.slice(1)), []);

  reply = (url) => (url.pathname.endsWith("/related") ? { type: "related", novels } : { novel });
  const { mangaInfo } = await NovelArchive.getMangaDetails("abc");
  assert.equal(mangaInfo.extras?.length, 1);
  assert.deepEqual(
    requests.map((url) => url.pathname),
    ["/api/novels/abc", "/api/novels/abc/related"],
  );
});

void test("the status starts with a capital and falls back like the website", () => {
  for (const [fields, expected] of [
    [{ release_status: "ongoing" }, "Ongoing"],
    [{ release_status: "Completed" }, "Completed"],
    [{ release_status: null, ongoing: "hiatus" }, "Hiatus"],
    [{ release_status: "ON_HOLD" }, "On Hold"],
    [{}, undefined],
  ] as const) {
    assert.equal(parseMangaDetails(details(fields)).status, expected);
  }
});

void test("stored genre IDs keep their upper case codes", () => {
  assert.equal(toGenreId("R*pe"), "r%2Ape");
  assert.equal(toGenreId("Slice of Life"), "slice%20of%20life");
});

void test("covers and illustrations accept every kind of link", () => {
  const links = [
    ["//cdn.example/a.jpg", "https://cdn.example/a.jpg"],
    ["/a.jpg", "https://novelarchive.st/a.jpg"],
    ["img/a.jpg", "https://novelarchive.st/img/a.jpg"],
    ["https://cdn.example/a.jpg", "https://cdn.example/a.jpg"],
  ];
  for (const [link, expected] of links) {
    assert.equal(parseMangaDetails(details({ cover_url: link })).thumbnailUrl, expected);
    const html = parseSourceChapterDetails(
      JSON.stringify({ content_html: `<img src="${link}"/>` }),
    );
    assert.ok(html.includes(`src="${expected}"`), html);
  }
});

void test("views fall back to the text field", () => {
  const list = (changes: Partial<Novel>) =>
    parseNovelList(JSON.stringify({ novels: [{ ...novel, ...changes }] })).novels[0].views;
  assert.equal(list({ views_number: 12345, views: "1" }), "12.3K");
  assert.equal(list({ views: "2500" }), "2.5K");
  assert.equal(list({}), undefined);
});

void test("a pasted link keeps a hyphenated ID and opens a novel that browsing hides", async () => {
  const id = "004fb9d9-bbe0-4ff9-984a-da3cabcee62b";
  const query = { title: `https://novelarchive.st/novel?id=${id}` };
  reply = () => ({ novel: { ...novel, id, genres: "Adult" } });
  assert.equal((await NovelArchive.getSearchResults(query, undefined)).items[0].mangaId, id);
  setHideAdultNovels(true);
  assert.equal((await NovelArchive.getSearchResults(query, undefined)).items[0].mangaId, id);
});

void test("adult novels are hidden until a reader or a single search shows them", async () => {
  delete state.novelarchive_hide_adult;
  assert.equal(getHideAdultNovels(), true);
  reply = () => ({ novels: [novel] });
  await NovelArchive.getSearchResults({ title: "" }, undefined);
  assert.match(requests.at(-1)!.searchParams.get("genres_exclude")!, /^adult,smut,mature,/);

  const metadata = new SearchForm(undefined, [], []).getSearchQueryMetadata();
  assert.equal(metadata.hideAdult, true);
  await NovelArchive.getSearchResults(
    { title: "", metadata: { ...metadata, hideAdult: false } },
    undefined,
  );
  assert.equal(requests.at(-1)?.searchParams.get("genres_exclude"), null);
  // Metadata saved before the search had this option follows the setting
  await NovelArchive.getSearchResults(
    { title: "", metadata: { status: "ongoing" } as never },
    undefined,
  );
  assert.match(requests.at(-1)!.searchParams.get("genres_exclude")!, /^adult,/);
});

void test("alternative titles are listed once and leave out the main title", () => {
  const names = ["Example", " Beispiel ", "Beispiel", "", "Exemple"];
  assert.deepEqual(parseMangaDetails(details({ associated_names: names })).secondaryTitles, [
    "Beispiel",
    "Exemple",
  ]);
});

void test("the chapter's title is shown above its text once", () => {
  assert.match(buildChapterHtml("<p>Text</p>", "Fire & Ice"), /<body><h2>Fire &amp; Ice<\/h2><p>/);
  assert.doesNotMatch(buildChapterHtml("<h1>One</h1><p>Text</p>", "One"), /<h2>/);
  assert.match(buildChapterHtml("<p>Text</p>", undefined), /<body><p>Text<\/p><\/body><\/html>$/);
});

void test("featured cards show the rating with the author or the views", async () => {
  reply = () => ({
    novels: [
      { ...novel, author: "Someone", views_number: 12345 },
      { ...novel, author: "Unknown", rating: null },
    ],
  });
  const [trending, , , , editors] = await NovelArchive.getDiscoverSections();
  const read = async (section: typeof trending) =>
    (await NovelArchive.getDiscoverSectionItems(section!, undefined)).items.map((item) =>
      item.type === "featuredCarouselItem"
        ? [item.supertitle, item.infoItems?.map((info) => info.text)]
        : [],
    );

  assert.deepEqual(await read(trending), [
    ["Fantasy", ["4.5", "Someone"]],
    ["Fantasy", undefined],
  ]);
  assert.deepEqual(await read(editors), [
    ["Someone", ["4.5", "12.3K"]],
    [undefined, undefined],
  ]);
});

void test("chapters use the position as ID and the printed number and title", () => {
  const names = [
    "Chapter 0 - Prologue",
    "Chapter 1.5 - Interlude",
    "Chapter 2 - 2: Joy",
    "Chapter 3 - 3",
    "Ch. 5: Named",
    "6 - Bare",
    ": 107th Huizong",
    "100 Days",
  ];
  assert.deepEqual(
    parseChapters(details({ chapter_names: names, total_chapters: "8" })).map((c) => [
      c.chapterId,
      c.chapNum,
      c.title,
    ]),
    [
      ["1", 0, "Prologue"],
      ["2", 1.5, "Interlude"],
      ["3", 2, "Joy"],
      ["4", 3, undefined],
      ["5", 5, "Named"],
      ["6", 6, "Bare"],
      ["7", 7, "107th Huizong"],
      ["8", 8, "100 Days"],
    ],
  );
  assert.deepEqual(
    parseChapters(details({ chapter_names: [], total_chapters: "2" })).map((c) => c.chapNum),
    [1, 2],
  );
  assert.deepEqual(
    parseChapters(details({ chapter_names: ["Chapter 1 - One"], total_chapters: "2" })).map((c) => [
      c.chapterId,
      c.title,
    ]),
    [
      ["1", "One"],
      ["2", undefined],
    ],
  );
  assert.deepEqual(
    parseSourceChapters(
      JSON.stringify({ chapters: [{ number: 7, title: "Chapter 5: Start" }, { number: 8 }] }),
    ).map((c) => [c.chapterId, c.chapNum, c.title]),
    [
      ["7", 5, "Start"],
      ["8", 8, undefined],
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
    () => parseChapterDetails(JSON.stringify({ chapter: { content: "Chapter not found." } })),
    /No text found/,
  );
  const story = `The key was not found, and ${"the search went on. ".repeat(4)}`;
  assert.match(parseChapterDetails(JSON.stringify({ chapter: { content: story } })), /not found/);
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

void test("Discover sections keep the owner's order and apply the settings", async () => {
  setDefaultGenres({ fantasy: "included", horror: "excluded" });
  setHideAdultNovels(true);
  reply = (url) => ({
    novels: [novel, { ...novel, genres: "Fantasy,Adult" }, { ...novel, genres: "Action" }],
    ...(url.pathname === "/api/novels" ? { pagination: { has_next: true } } : {}),
  });

  const sections = await NovelArchive.getDiscoverSections();
  assert.deepEqual(
    sections.map((section) => section.title),
    ["Trending", "Top Rated", "Recently Added", "Latest Updates", "Editor's Choice", "Genres"],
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
      "/api/novelsrating",
      "/api/novels",
      "/api/novels/recently-updated",
      "/api/novels/editors-choice",
    ],
  );
});

void test("the genre section hides adult genres, and a tapped genre keeps the hidden ones", async () => {
  setDefaultGenres({ horror: "included", harem: "excluded" });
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
  assert.match(requests.at(-1)!.searchParams.get("genres_exclude")!, /^harem,adult,/);
});

void test("hiding MTL drops titles and chapters that say so, unless the search asks for them", async () => {
  const mtl = { ...novel, title: "Example (MTL)" };
  reply = (url) => {
    if (url.pathname.endsWith("/sources")) return { sources: [{ id: "mirror" }] };
    if (url.pathname.endsWith("/chapters")) return { chapters: [{ number: 1, title: "mtl" }] };
    if (url.pathname.endsWith("/abc")) {
      const chapter_names = ["Chapter 1 - One [MTL]", "Chapter 2 - Mtlx"];
      return { novel: { ...novel, chapter_names, total_chapters: "2" } };
    }
    return { novels: [novel, mtl], pagination: { has_next: true } };
  };
  const count = async () => {
    const sections = await NovelArchive.getDiscoverSections();
    return [
      (await NovelArchive.getDiscoverSectionItems(sections[0]!, undefined)).items.length,
      (await NovelArchive.getDiscoverSectionItems(sections[1]!, undefined)).items.length,
      (await NovelArchive.getSearchResults({ title: "example" }, undefined)).items.length,
      (await NovelArchive.getSearchResults({ title: "example mtl" }, undefined)).items.length,
      (await NovelArchive.getChapters(manga)).length,
    ];
  };

  assert.deepEqual(await count(), [2, 2, 2, 2, 3]);
  setHideMtl(true);
  assert.deepEqual(await count(), [1, 1, 1, 2, 1]);
  assert.equal((await NovelArchive.getChapters(manga))[0]?.chapterId, "2");
});

void test("search sends every filter, and genres picked in a search replace the defaults", async () => {
  setDefaultGenres({ horror: "included" });
  reply = () => ({ novels: [novel], pagination: { has_next: false } });
  const form = new SearchForm(
    {
      status: "completed",
      source: "mirror",
      hideAdult: false,
      genreMatch: "any",
      genres: { [toGenreId("Slice of Life")]: "included", adult: "excluded" },
    },
    [],
    [],
  );
  const result = await NovelArchive.getSearchResults(
    { title: "lord ", metadata: form.getSearchQueryMetadata() },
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
    assert.deepEqual(
      requests.splice(0).map((url) => url.pathname),
      ["/api/novels/abc"],
    );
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
    const chapter_names = ["Chapter 1 - Start", "Chapter 3 - Next"];
    return { novel: { ...novel, chapter_names, total_chapters: "2" } };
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
