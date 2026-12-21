/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import test from "node:test";

import { ContentRating, type Chapter, type Request, type Response } from "@paperback/types";

const application = {
  getState: (_key: string): unknown => undefined,
  decodeHTMLEntities: (value: string) => value,
  arrayBufferToUTF8String: (data: ArrayBuffer) => new TextDecoder().decode(data),
  scheduleRequest: async (_request: Request): Promise<[Response, ArrayBuffer]> => {
    throw new Error("Unexpected network request");
  },
};
Object.defineProperty(globalThis, "Application", { configurable: true, value: application });
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url.includes("/src/VyManga/") && url.endsWith(".ts"))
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
const { VyManga } = await import("../../src/VyManga/main");
const { extractMangaId, parseCards, parseChapters, parseMangaDetails, parseSlides } =
  await import("../../src/VyManga/parsers");
hook.deregister();
const cheerio = await import("cheerio");
const chapter: Chapter = {
  chapterId: "https://aovheroes.com/rds/br/rdsd?data=expired",
  chapNum: 1,
  title: "Vol.1 Chapter 1",
  langCode: "en",
  volume: 0,
  sourceManga: {
    mangaId: "example",
    mangaInfo: {
      primaryTitle: "Example",
      secondaryTitles: [],
      thumbnailUrl: "https://example.com/cover.jpg",
      synopsis: "",
      contentRating: ContentRating.EVERYONE,
    },
  },
};
const reply = (url: string, body: string): [Response, ArrayBuffer] => [
  { url, status: 200, headers: {}, cookies: [] },
  new TextEncoder().encode(body).buffer,
];
const row =
  '<a class="list-chapter" href="https://aovheroes.com/rds/br/rdsd?data=fresh"><span class="v2-ch-vol">Vol.1</span> <span class="v2-ch-name"><b>Chapter 1</b> </span> <span class="v2-ch-date">Jan 01, 2026</span></a>';

void test("refreshes expiring reader links while returning the original saved chapter ID", async (t) => {
  const requests: string[] = [];
  t.mock.method(application, "scheduleRequest", async (request: Request) => {
    requests.push(request.url);
    return reply(
      request.url,
      requests.length === 1
        ? row
        : '<div class="carousel-item"><img class="d-block lozad" data-src="https://cdn.example/01.jpg" src="/web/img/loading.gif"></div><img class="d-block" src="https://cdn.example/ad.jpg">',
    );
  });
  assert.deepEqual(await VyManga.getChapterDetails(chapter), {
    id: chapter.chapterId,
    mangaId: "example",
    pages: ["https://cdn.example/01.jpg"],
  });
  assert.deepEqual(requests, [
    "https://mangavyvy.net/manga/example",
    "https://aovheroes.com/rds/br/rdsd?data=fresh&view=0",
  ]);
});
void test("does not substitute an ambiguous or missing chapter after refreshing links", async (t) => {
  for (const html of ["<p>No chapters</p>", row + row.replace("data=fresh", "data=other")]) {
    let requests = 0;
    t.mock.method(application, "scheduleRequest", async (request: Request) => {
      requests++;
      return reply(request.url, html);
    });
    await assert.rejects(VyManga.getChapterDetails(chapter), /refresh.*chapter link/i);
    assert.equal(requests, 1);
  }
});

// Trimmed from the site's markup on 2026-12-21.
const BASE = "https://mangavyvy.net";
const card = (href: string, img: string, chapter: string) =>
  `<article class="comic-card"><a href="${href}"><div>${img}<span class="v2-card-updated">1m</span></div><h3>How to Draw an Ellipse</h3><p> ${chapter} </p></a></article>`;
const slide = (stats: string, tags = '<span class="tw:rounded-full">Drama</span>') =>
  `<article class="hero-slide"><div class="tw:relative"><a href="${BASE}/manga/define-the-relationship_-l"><img src="https://img.example/70336.png" alt="Define The Relationship"></a><div><p><a href="${BASE}/manga/define-the-relationship_-l">Define The Relationship</a></p><p>디파인 더 릴레이션쉽</p><ul>${stats}</ul><div class="tw:hidden">${tags}</div><div class="v2-desc"> Carlyle, a non-dominant Alpha. </div></div></div></article>`;

void test("cards show the latest chapter, lazy covers and the adult mark", () => {
  const $ = cheerio.load(
    card(
      "/manga/how-to-draw-an-ellipse",
      '<img class="v2-cover" src="https://img.example/113552.png">',
      "Ch. 253",
    ) +
      card(
        "/manga/capitalist-harem",
        '<img class="lozad v2-cover cover-adult" data-src="https://img.example/109561.png" src="/web/img/blank.gif">',
        "Ch. 0",
      ),
  );
  assert.deepEqual(parseCards($, BASE), [
    {
      mangaId: "how-to-draw-an-ellipse",
      title: "How to Draw an Ellipse",
      imageUrl: "https://img.example/113552.png",
      subtitle: "Ch. 253",
      adult: false,
    },
    {
      mangaId: "capitalist-harem",
      title: "How to Draw an Ellipse",
      imageUrl: "https://img.example/109561.png",
      subtitle: "Ch. 0",
      adult: true,
    },
  ]);
});

void test("series ids keep the whole slug", () => {
  for (const slug of [
    "sign+",
    "cant-hold++",
    "define-the-relationship_-l",
    "how-to-draw-an-ellipse",
  ])
    assert.equal(extractMangaId(`${BASE}/manga/${slug}?ref=home`), slug);
  assert.equal(extractMangaId(`${BASE}/genre/drama`), undefined);
  assert.equal(extractMangaId(`${BASE}/manga/a b`), undefined, "a space is not an id character");
});

void test("Popular Manga slides carry authors, the summary, rating and compact views", () => {
  const stats =
    '<li><i class="fas fa-star"></i> 8.57/10 <span>(7,035)</span></li><li><i class="fas fa-eye"></i> 12,988,656</li><li><span>Completed</span></li><li><i class="fas fa-user-edit"></i> Flona, Chada </li>';
  const [item] = parseSlides(cheerio.load(slide(stats)), BASE, ContentRating.MATURE);
  assert.deepEqual(item, {
    type: "featuredCarouselItem",
    mangaId: "define-the-relationship_-l",
    title: "Define The Relationship",
    imageUrl: "https://img.example/70336.png",
    supertitle: "Flona, Chada",
    summary: "Carlyle, a non-dominant Alpha.",
    infoItems: [
      { symbol: "star.fill", text: "8.57" },
      { symbol: "eye.fill", text: "13M" },
    ],
    contentRating: ContentRating.MATURE,
  });

  const [unrated] = parseSlides(
    cheerio.load(
      slide(
        '<li><i class="fas fa-star"></i> 0.00/10 <span>(0)</span></li><li><i class="fas fa-eye"></i> 999</li><li><i class="fas fa-user-edit"></i> -- </li>',
        "<span>Smut</span>",
      ),
    ),
    BASE,
    ContentRating.MATURE,
  );
  assert.equal(unrated.supertitle, undefined, "the site's -- placeholder is not an author");
  assert.deepEqual(unrated.infoItems, [{ symbol: "eye.fill", text: "999" }]);
  assert.equal(unrated.contentRating, ContentRating.ADULT);
});

void test("series details read the definition list and the status badge", () => {
  const html = `<div class="div-manga"><img class="manga-cover-main" src="https://img.example/62616.png"><div class="v2-hero-head"><h1 class="title">How To Draw an Ellipse</h1><p>타원을 그리는 법</p><div><span><i class="fas fa-star"></i> <strong>9.06</strong>/10 <span>(57 votes)</span></span><span><i class="fas fa-eye"></i> 109,896</span><span><i class="fas fa-bookmark"></i> 583 followers</span><span><span>Ongoing</span></span></div></div><dl><dt>Authors</dt><dd><a href="${BASE}/author/41885">섬멍</a></dd><dt>Artists</dt><dd><a href="${BASE}/author/41885">섬멍</a><a href="${BASE}/author/1">--</a></dd><dt>Genres</dt><dd><a href="${BASE}/genre/drama">Drama</a><a href="${BASE}/genre/webtoons">Webtoons</a><a href="${BASE}/genre/webtoons">Webtoons</a></dd></dl></div><div class="summary"><div class="content"> A summary. </div></div>`;
  const { mangaInfo } = parseMangaDetails(
    cheerio.load(html),
    BASE,
    "how-to-draw-an-ellipse",
    `${BASE}/manga/how-to-draw-an-ellipse`,
    ContentRating.MATURE,
  );
  assert.equal(mangaInfo.primaryTitle, "How To Draw an Ellipse");
  assert.equal(mangaInfo.thumbnailUrl, "https://img.example/62616.png");
  assert.equal(mangaInfo.synopsis, "A summary.");
  assert.equal(mangaInfo.author, "섬멍");
  assert.equal(mangaInfo.artist, "섬멍");
  assert.equal(mangaInfo.status, "Ongoing");
  assert.equal(mangaInfo.isWebtoon, true);
  assert.deepEqual(
    mangaInfo.tagGroups?.[0]?.tags.map((tag) => tag.title),
    ["Drama", "Webtoons"],
  );
  assert.deepEqual(mangaInfo.secondaryTitles, ["타원을 그리는 법"]);
  assert.equal(mangaInfo.rating, 0.906);
  assert.deepEqual(mangaInfo.additionalInfo, { Views: "109.9K", Followers: "583" });
  assert.deepEqual(mangaInfo.extras, []);
});

void test("series details list same-author titles and recommendations, and skip an unrated score", () => {
  const card = (slug: string, chapter: string) =>
    `<div class="comic-card"><a href="${BASE}/manga/${slug}"><img data-src="https://img.example/${slug}.jpg"><h3>${slug}</h3><p>${chapter}</p></a></div>`;
  const html = `<div class="div-manga"><div class="v2-hero-head"><h1>Jinx</h1><div><span><i class="fas fa-star"></i> <strong>0.00</strong>/10 <span>(0 votes)</span></span></div></div></div><div class="v2-same-author"><p class="comment-title">Same Author/Artist</p>${card("bj-alex-em", "Ch. 97")}</div><div class="div-recommendations"><p class="title">Recommendations</p>${card("abnormal-rommate", "Ch. 125 · Side Story 25")}${card("sign+", "No chapters yet")}</div>`;
  const { mangaInfo } = parseMangaDetails(
    cheerio.load(html),
    BASE,
    "jinx",
    `${BASE}/manga/jinx`,
    ContentRating.MATURE,
  );
  assert.equal(mangaInfo.rating, undefined);
  assert.equal(mangaInfo.additionalInfo, undefined);
  assert.deepEqual(mangaInfo.extras, [
    {
      type: "relation",
      id: "same_author",
      title: "Same Author/Artist",
      items: [
        {
          id: "bj-alex-em",
          title: "bj-alex-em",
          imageUrl: "https://img.example/bj-alex-em.jpg",
          subtitle: "Ch. 97",
        },
      ],
    },
    {
      type: "relation",
      id: "recommendations",
      title: "Recommendations",
      items: [
        {
          id: "abnormal-rommate",
          title: "abnormal-rommate",
          imageUrl: "https://img.example/abnormal-rommate.jpg",
          subtitle: "Ch. 125",
        },
        { id: "sign+", title: "sign+", imageUrl: "https://img.example/sign+.jpg" },
      ],
    },
  ]);
});

void test("chapters keep the whole label as their title and read volume, number and date", () => {
  const rows =
    row.replace("data=fresh", "data=six").replace("Chapter 1", "Chapter 6") +
    '<a class="list-chapter" href="https://aovheroes.com/rds/br/rdsd?data=late"><span class="v2-ch-name"><b>Chapter 248.5</b> </span> <span class="v2-ch-date">Aug 03, 2026</span></a>';
  const [six, late] = parseChapters(cheerio.load(rows), BASE, chapter.sourceManga);
  assert.equal(six.title, "Vol.1 Chapter 6");
  assert.equal(six.volume, 1);
  assert.equal(six.chapNum, 6);
  assert.equal(six.publishDate?.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(six.sortingIndex, 2);
  assert.equal(late.title, "Chapter 248.5");
  assert.equal(late.volume, 0);
  assert.equal(late.chapNum, 248.5);
});
