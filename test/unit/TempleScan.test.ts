/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import test from "node:test";

import {
  ContentRating,
  type Chapter,
  type Request,
  type Response,
  type SourceManga,
} from "@paperback/types";

import { unsafeIds } from "./helpers/ids";

const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const application = {
  getState: (_key: string): unknown => undefined,
  SelectorRegistry: { registerSelector: () => undefined, selector: () => undefined },
  Selector: (_base: object, name: string) => name,
  getDefaultUserAgent: async () => SAFARI,
  // The device takes only strings here, so an array of names has to fail the test too.
  decodeHTMLEntities: (value: string) => value.replaceAll("&amp;", "&"),
  arrayBufferToUTF8String: (data: ArrayBuffer) => new TextDecoder().decode(data),
  scheduleRequest: async (_request: Request): Promise<[Response, ArrayBuffer]> => {
    throw new Error("Unexpected network request");
  },
};
Object.defineProperty(globalThis, "Application", { configurable: true, value: application });
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url.includes("/src/TempleScan/") && url.endsWith(".ts"))
      return {
        format: "module",
        shortCircuit: true,
        source: Reflect.apply(stripTypeScriptTypes, undefined, [
          readFileSync(new URL(url), "utf8"),
          { mode: "transform", sourceUrl: url },
        ]),
      };
    return nextLoad(url, context);
  },
});
const { TempleScanAdvancedSearchForm } = await import("../../src/TempleScan/forms");
const { TempleScan } = await import("../../src/TempleScan/main");
const { TempleScanInterceptor } = await import("../../src/TempleScan/network");
const { DISCOVER_SECTIONS } = await import("../../src/TempleScan/models");
const {
  parseCatalog,
  parseChapters,
  parseFeatured,
  parseHomeRow,
  parseLatestUpdates,
  parseMangaDetails,
  parseNovelChapter,
  parseNovels,
  parseTopPicksSections,
  parseTopPicksShelf,
  parseTrending,
  toCarouselItem,
  toSearchResultItem,
} = await import("../../src/TempleScan/parsers");
hook.deregister();

const sourceManga: SourceManga = {
  mangaId: "high-society",
  mangaInfo: {
    primaryTitle: "High Society",
    secondaryTitles: [],
    thumbnailUrl: "https://media.templecomic.com/file/covers/a.webp",
    synopsis: "",
    contentRating: ContentRating.ADULT,
  },
};
const resized = (url: string) => `/_next/image?url=${encodeURIComponent(url)}&amp;w=3840&amp;q=75`;
const chapter = (slug: string, name: string, title: string | null = null, price = 0) => ({
  chapter_slug: slug,
  chapter_name: name,
  chapter_title: title,
  price,
  created_at: "2026-12-23T23:51:43.845Z",
});

void test("chapters follow the API's cursor and keep their saved ids", async () => {
  const requested: string[] = [];
  const pages = [
    {
      data: [chapter("chapter-112", "Chapter 112", null, 1), chapter("chapter-111", "Chapter 111")],
      pagination: { nextCursor: "111", hasMore: true },
    },
    {
      data: [chapter("69405-chapter-1", "chapter 1", "End Of Season 1")],
      pagination: { nextCursor: null, hasMore: false },
    },
  ];
  application.scheduleRequest = async (request) => {
    const body = JSON.stringify(pages[requested.length]);
    requested.push(request.url);
    return [
      { url: request.url, status: 200, headers: {}, cookies: [] },
      new TextEncoder().encode(body).buffer,
    ];
  };
  const chapters = await TempleScan.getChapters(sourceManga);
  assert.deepEqual(requested, [
    "https://templecomic.com/api/comic/high-society/chapters?take=200&direction=desc",
    "https://templecomic.com/api/comic/high-society/chapters?take=200&direction=desc&cursor=111",
  ]);
  assert.deepEqual(
    chapters.map(({ chapterId, chapNum, title }) => [chapterId, chapNum, title]),
    [
      ["chapter-111", 111, ""],
      ["69405-chapter-1", 1, "End Of Season 1"],
    ],
  );
  assert.equal(chapters[0].publishDate?.toISOString(), "2026-12-23T23:51:43.845Z");
});

void test("premium chapters are marked when shown", () => {
  const site = [
    chapter("chapter-112", "Chapter 112", null, 1),
    chapter("chapter-10", "Chapter 10 The end"),
    chapter("chapter-56-5", "56.5"),
  ];
  assert.deepEqual(
    parseChapters(site, sourceManga, true).map(({ chapterId, chapNum, title }) => [
      chapterId,
      chapNum,
      title,
    ]),
    [
      ["chapter-112#paid", 112, "(LOCKED)"],
      ["chapter-10", 10, "The end"],
      ["chapter-56-5", 56.5, ""],
    ],
  );
  assert.equal(parseChapters(site, sourceManga, false).length, 2);
});

void test("details come from the page as served", () => {
  const html = `
    <script type="application/ld+json">{"@type":"Organization","name":"Temple Scan"}</script>
    <script type="application/ld+json">${JSON.stringify({
      "@type": "ComicSeries",
      name: "Tears &amp; Flowers",
      alternateName: ["시든 꽃에 눈물을", "Tears for Withered Flowers"],
      description: "Cut short…",
      image: "https://media.templecomic.com/file/covers/b.jpg",
      author: { name: "Toyo" },
      genre: ["Drama", "Age Gap"],
    })}</script>
    <a href="/comics?tags=%2B18">+18</a><a href="/comics?tags=Drama">Drama</a>
    <div id="series-synopsis-mobile">The whole synopsis.</div>
    <div id="series-synopsis-wide">The whole synopsis.</div>
    <dl><dt>Status</dt><dd>Dropped</dd><dt>Type</dt><dd>Comic</dd></dl>`;
  const { mangaInfo } = parseMangaDetails(html, "tears");
  assert.equal(mangaInfo.primaryTitle, "Tears & Flowers");
  assert.deepEqual(mangaInfo.secondaryTitles, ["시든 꽃에 눈물을", "Tears for Withered Flowers"]);
  assert.equal(mangaInfo.synopsis, "The whole synopsis.");
  assert.equal(mangaInfo.status, "Cancelled");
  assert.equal(mangaInfo.author, "Toyo");
  assert.deepEqual(mangaInfo.tagGroups?.[0].tags, [
    { id: "adult", title: "Adult" },
    { id: "drama", title: "Drama" },
    { id: "age-gap", title: "Age Gap" },
  ]);
});

void test("the featured slides keep the original cover and drop adverts", () => {
  const html = `<section aria-label="Featured series">
    <div class="swiper-slide"><a href="/comic/tears"><img alt="Tears" src="${resized("https://media.templecomic.com/file/covers/b.jpg")}"></a></div>
    <div class="swiper-slide"><a href="/subscriptions"><img alt="Read early" src="https://media.templecomic.com/file/promo.webp"></a></div>
    <div class="swiper-slide"><a href="/comic/new-one"><img alt="New One" src="${resized("/temple_thumbnail.webp")}"></a></div>
  </section>`;
  assert.deepEqual(
    parseFeatured(html, [{ series_slug: "tears", title: "Tears", total_views: 52_941_383 }]),
    [
      {
        type: "featuredCarouselItem",
        mangaId: "tears",
        title: "Tears",
        imageUrl: "https://media.templecomic.com/file/covers/b.jpg",
        infoItems: [{ symbol: "eye.fill", text: "52.9M" }],
        contentRating: ContentRating.ADULT,
      },
      {
        type: "featuredCarouselItem",
        mangaId: "new-one",
        title: "New One",
        imageUrl: "https://templecomic.com/temple_thumbnail.webp",
        infoItems: undefined,
        contentRating: ContentRating.ADULT,
      },
    ],
  );
});

void test("a latest card opens its newest free chapter", () => {
  const row = (id: string, number: string, premium: boolean) =>
    `<div><a href="/comic/${id}/chapter-${number}"><span>Ch<span>apter</span><span>.</span>&nbsp;<span>${number}</span></span><time datetime="2026-12-27T19:25:25.706Z"><span>7h</span></time><span>${premium ? ", premium" : ""}, Title</span></a></div>`;
  const card = (id: string, rows: string) =>
    `<article><img src="${resized(`https://media.templecomic.com/file/covers/${id}.webp`)}"><h3><a href="/comic/${id}">${id}</a></h3>${rows}</article>`;
  const html = `
    <section><h2>New Series</h2>${card("other", row("other", "1", false))}</section>
    <section><h2>Latest Updates</h2>
      ${card("mixed", row("mixed", "43", true) + row("mixed", "0", false))}
      ${card("paid", row("paid", "16", true))}
    </section>`;
  assert.deepEqual(
    parseLatestUpdates(html).map((item) =>
      item.type === "chapterUpdatesCarouselItem"
        ? [item.mangaId, item.chapterId, item.subtitle, item.imageUrl]
        : [],
    ),
    [["mixed", "chapter-0", "Ch. 0", "https://media.templecomic.com/file/covers/mixed.webp"]],
  );
});

void test("search rows show the latest chapter and views", () => {
  const series = { series_slug: "a", title: " Doberman", thumbnail: "https://x.example/a.webp" };
  assert.equal(
    toSearchResultItem({ ...series, latest: { name: "Chapter 60" }, total_views: 1_550_680 })
      .subtitle,
    "Ch. 60 • ▶︎ 1.6M",
  );
  assert.equal(toSearchResultItem(series).subtitle, undefined);
  assert.equal(toSearchResultItem(series).title, "Doberman");
});

void test("pages send a browser's headers and images only the referer", async () => {
  const interceptor = new TempleScanInterceptor("main");
  const headersFor = async (url: string) =>
    (await interceptor.interceptRequest({ url, method: "GET" })).headers ?? {};

  const page = await headersFor("https://templecomic.com/comics");
  assert.equal(page["sec-fetch-dest"], "document");
  assert.equal(page.referer, "https://templecomic.com/");

  for (const host of ["media.templecomic.com", "media.templetoons.com"])
    assert.deepEqual(await headersFor(`https://${host}/file/x/uploads/1.jpg?e=1&s=2`), {
      referer: "https://templecomic.com/",
      "user-agent": SAFARI,
    });
  assert.deepEqual(await headersFor("https://covers.example/a.jpg"), { "user-agent": SAFARI });
});

// The site streams its data as pieces of one text, cut anywhere.
const appPage = (data: string) => {
  const cut = Math.floor(data.length / 2);
  return [data.slice(0, cut), data.slice(cut)]
    .map((piece) => `<script>self.__next_f.push(${JSON.stringify([1, piece])})</script>`)
    .join("");
};

void test("the home page keeps the site's order, with novels before Top Picks", () => {
  assert.deepEqual(
    DISCOVER_SECTIONS.map(({ title }) => title),
    [
      "Featured",
      "Trending Series",
      "One Shot",
      "Latest Updates",
      "New Series",
      "Staff Picks",
      "Novels",
      "Top Picks",
    ],
  );
});

void test("One Shot and Staff Picks rows read their own cards", () => {
  const card = (id: string, facts: string) =>
    `<div role="listitem"><a href="/comic/${id}"><img src="${resized(`https://media.templecomic.com/file/covers/${id}.webp`)}"><img src="/logo.png"><h3><span>${id}</span></h3>${facts}</a></div>`;
  const html = `
    <section aria-labelledby="one-shots-heading">${card("shot", '<span title="Views">33.9K Views</span><span title="Chapters"><span>8<span> Chapters</span></span></span>')}</section>
    <section aria-labelledby="staff-picks-heading">${card("pick", '<span title="Chapters">28 Chapters</span><span title="Rating out of 5">4.5</span>')}</section>`;
  const rows = ["one-shots-heading", "staff-picks-heading"].map((id) =>
    parseHomeRow(html, id).map((item) =>
      item.type === "simpleCarouselItem"
        ? [item.mangaId, item.title, item.subtitle, item.imageUrl]
        : [],
    ),
  );
  assert.deepEqual(rows, [
    [["shot", "shot", "8 Chs", "https://media.templecomic.com/file/covers/shot.webp"]],
    [["pick", "pick", "28 Chs • ★ 4.5", "https://media.templecomic.com/file/covers/pick.webp"]],
  ]);
});

void test("Top Picks chips open the site's own shelves", () => {
  const cover = "https://media.templecomic.com/file/covers/a.webp";
  const html = appPage(
    `7d:["$","$L8a",null,{"data":${JSON.stringify({
      cards: [
        { href: "/comic/a", title: 'A "quoted" ] title', views: 52_941_692, cover },
        { href: "/comic/b", title: "B", views: 900, cover },
      ],
      shelves: [
        { key: "all", label: "All", picks: [0, 1] },
        { key: "harem", label: "Harem", picks: [1] },
      ],
    })}}]\n`,
  );
  assert.deepEqual(parseTopPicksSections(html), [
    {
      type: "genresCarouselItem",
      name: "All",
      searchQuery: { title: "", metadata: { topPicks: "all" } },
    },
    {
      type: "genresCarouselItem",
      name: "Harem",
      searchQuery: { title: "", metadata: { topPicks: "harem" } },
    },
  ]);
  assert.deepEqual(
    parseTopPicksShelf(html, "all").map(({ mangaId, title, subtitle }) => [
      mangaId,
      title,
      subtitle,
    ]),
    [
      ["a", 'A "quoted" ] title', "▶︎ 52.9M"],
      ["b", "B", "▶︎ 900"],
    ],
  );
  assert.deepEqual(
    parseTopPicksShelf(html, "harem").map(({ mangaId }) => mangaId),
    ["b"],
  );
});

void test("a trending chip reads its own list", () => {
  const entry = (slug: string, views: Record<string, number>) => ({
    title: slug.toUpperCase(),
    series_slug: slug,
    series_type: "Comic",
    thumbnail: "https://media.templecomic.com/file/covers/a.webp",
    ...views,
  });
  const html = appPage(
    `88:["$","$L8d",null,{"data":${JSON.stringify({
      dayRes: [entry("today", { day_views: 5231 })],
      weekRes: [entry("week", { week_views: 1 })],
      mensualRes: [entry("month", { month_views: 638_015 })],
    })},"details":{"today":{"rating":4.6333,"chapters":141},"month":{"rating":null}}}]\n`,
  );
  assert.deepEqual(
    (["day", "month"] as const).map((range) =>
      parseTrending(html, range).map(({ mangaId, subtitle }) => [mangaId, subtitle]),
    ),
    [[["today", "★ 4.6 • ▶︎ 5.2K"]], [["month", "▶︎ 638K"]]],
  );
});

void test("the catalog and the novels come from the page's data", () => {
  const thumbnail = "https://media.templecomic.com/file/covers/a.webp";
  const catalog = parseCatalog(
    appPage(
      `2:[{"title":"Not a series","slug":"x"}]\n13:["$","$L77",null,{"_d":${JSON.stringify([
        { title: "A \\ B", series_slug: "a-b", series_type: "Comic", thumbnail, total_views: 5 },
      ])}}]\n`,
    ),
  );
  assert.equal(catalog?.[0].series_slug, "a-b");
  assert.equal(parseCatalog(appPage("2:[]\n")), undefined);

  const [novel] = parseNovels(
    appPage(
      `7c:["$","$L83",null,{"series":${JSON.stringify([
        {
          title: "Wild Night (novel)",
          series_slug: "wild-night-novel",
          series_type: "Novel",
          thumbnail,
          Chapter: [chapter("chapter-23", "Chapter 23")],
        },
      ])}}]\n`,
    ),
  );
  const item = toCarouselItem(novel);
  assert.equal(item.type === "simpleCarouselItem" && item.subtitle, "Ch. 23 • Novel");
  assert.equal(novel.update_chapter, "2026-12-23T23:51:43.845Z");
});

void test("a novel is marked as one and its chapter is served as XHTML", () => {
  const details = parseMangaDetails(
    `<script type="application/ld+json">{"@type":"Book","name":"Wild Night (novel)"}</script>`,
    "wild-night-novel",
  );
  assert.equal(details.mangaInfo.primaryTitle, "Wild Night (novel)");
  assert.equal(details.mangaInfo.contentType, "novel");
  assert.equal(details.mangaInfo.isWebtoon, false);

  const novelChapter: Chapter = {
    chapterId: "chapter-1",
    sourceManga: details,
    langCode: "en",
    chapNum: 1,
  };
  assert.deepEqual(
    parseNovelChapter(
      `<main><article class="novel-prose"><p dir="ltr">&lt;02&gt;&nbsp;One<br>two</p><script>ad()</script></article></main>`,
      novelChapter,
    ),
    {
      type: "html",
      id: "chapter-1",
      mangaId: "wild-night-novel",
      html: `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><p dir="ltr">&lt;02&gt;&#xa0;One<br/>two</p></body></html>`,
    },
  );
  assert.equal(parseNovelChapter("<main></main>", novelChapter), undefined);
});

const serve = (answers: Record<string, string>): string[] => {
  const urls: string[] = [];
  application.scheduleRequest = async ({ url }) => {
    urls.push(url);
    const body = answers[url];
    const buffer = new TextEncoder().encode(body ?? "").buffer;
    return [
      { url, status: body === undefined ? 404 : 200, headers: {}, cookies: [] } as Response,
      buffer as ArrayBuffer,
    ];
  };
  return urls;
};

void test("a comic's pages are asked for with the token its page holds", async () => {
  const comicChapter: Chapter = {
    chapterId: "chapter-60",
    sourceManga: { mangaId: "evil-husband", mangaInfo: {} } as SourceManga,
    langCode: "en",
    chapNum: 60,
  };
  const page = "https://templecomic.com/comic/evil-husband/chapter-60";
  const image = "https://media.templecomic.com/file/uploads/1.jpg?e=1&s=x";
  serve({
    [page]: appPage(`94:[{"nextChapterToken":"no"}]\n95:["$","$L9d",null,{"token":"ab+/="}]\n`),
    "https://templecomic.com/api/chapter-images?t=ab%2B%2F%3D": JSON.stringify({ images: [image] }),
  });
  assert.deepEqual(await TempleScan.getChapterDetails(comicChapter), {
    id: "chapter-60",
    mangaId: "evil-husband",
    pages: [image],
  });

  serve({ [page]: appPage("94:[]\n") });
  await assert.rejects(TempleScan.getChapterDetails(comicChapter), /may be locked/);
});

void test("search filters comics itself and has the site filter novels", async () => {
  const thumbnail = "https://media.templecomic.com/file/covers/a.webp";
  const comic = (slug: string, status: string, genres: string[]) => ({
    title: ` ${slug.toUpperCase()}`,
    series_slug: slug,
    series_type: "Comic",
    thumbnail,
    status,
    tag_series: genres.map((name) => ({ tag: { name } })),
  });
  const catalog = appPage(
    `13:["$","$L77",null,{"_d":${JSON.stringify([
      comic("b", "Dropped", ["Romance", "Original novel "]),
      comic("a", "Dropped", ["Original novel ", "Romance", "Drama"]),
      comic("c", "Ongoing", ["Romance", "Original novel "]),
      comic("d", "Dropped", ["Romance"]),
    ])}}]\n`,
  );
  const novels = appPage(
    `7c:["$","$L83",null,{"series":${JSON.stringify([
      { title: "N", series_slug: "n", series_type: "Novel", thumbnail, Chapter: [] },
    ])}}]\n`,
  );
  const filtered =
    "https://templecomic.com/novels?status=Dropped&tags=Original%20novel&tags=Romance";
  const urls = serve({ "https://templecomic.com/comics": catalog, [filtered]: novels });
  const search = async (type?: string) =>
    (
      await TempleScan.getSearchResults(
        {
          title: "",
          metadata: {
            status: "Dropped",
            genres: ["romance", "original-novel"],
            ...(type ? { type } : {}),
          },
        },
        undefined,
        { id: "title", label: "Title A-Z" },
      )
    ).items.map(({ mangaId }) => mangaId);
  assert.deepEqual(await search(), ["a", "b", "n"]);
  assert.deepEqual(await search("comic"), ["a", "b"]);
  urls.length = 0;
  assert.deepEqual(await search("novel"), ["n"]);
  assert.deepEqual(urls, [filtered]);
});

void test("the search form keeps ids the app accepts and leaves unset filters out", () => {
  const genres = ["age-gap", "+18"];
  const form = new TempleScanAdvancedSearchForm({ title: "", metadata: { genres } });
  assert.deepEqual(unsafeIds(form.getSections()), []);
  assert.deepEqual(form.getSearchQueryMetadata(), { genres });
  assert.deepEqual(
    Object.keys(
      new TempleScanAdvancedSearchForm({ title: "", metadata: {} }).getSearchQueryMetadata(),
    ),
    [],
  );
});

void test("New Series shows the latest chapter with the home page's rating", async () => {
  const series = ["new", "unrated"].map((slug) => ({
    title: slug,
    series_slug: slug,
    series_type: "Comic",
    thumbnail: "https://media.templecomic.com/file/covers/a.webp",
    latest: { name: "Chapter 9" },
  }));
  serve({
    "https://templecomic.com/comics": appPage(`13:[${JSON.stringify(series)}]\n`),
    "https://templecomic.com/": appPage(
      `1:["$",{"details":{"other":{"altTitle":"{","rating":2}}}]\n2:["$",{"details":{"new":{"altTitle":"x","rating":4.5,"chapters":10}}}]\n`,
    ),
  });
  const section = DISCOVER_SECTIONS.find(({ id }) => id === "new-series");
  assert.ok(section);
  await TempleScan.cloudflareBypassCompleted({ url: "", method: "GET" }, [], {});
  const { items } = await TempleScan.getDiscoverSectionItems(section, undefined);
  await TempleScan.cloudflareBypassCompleted({ url: "", method: "GET" }, [], {});
  assert.deepEqual(
    items.map((item) => item.type === "simpleCarouselItem" && item.subtitle),
    ["Ch. 9 • ★ 4.5", "Ch. 9"],
  );
});
