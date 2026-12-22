/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

import * as cheerio from "cheerio";

import type { Settings } from "../../src/Toonkotsu/models";
import {
  allows,
  blockedGroupKeys,
  creatorSlug,
  creditOf,
  fromChapterId,
  parseChapters,
  parseDetailedTags,
  parseFlight,
  parseMangaDetails,
  parseMangaIdFromUrl,
  toChapterId,
  toFeaturedItem,
  toSearchResult,
} from "../../src/Toonkotsu/parsers";
import { parseSlices } from "../../src/Toonkotsu/utils";

const settings: Settings = {
  ratings: ["safe", "suggestive"],
  browse: ["safe", "suggestive"],
  origins: ["ja", "ko", "zh", "en"],
  native: false,
  original: false,
  tags: new Set(),
  detailed: [],
  publishers: new Set(),
};

const sourceManga = { mangaId: "wd84ze5xk", mangaInfo: {} } as never;

void test("chapter ids swap the site's `~` for a character the app accepts, and back", () => {
  const id = "wwzq61b2n~x~ub6ththpyyzj~ch0370.2";
  assert.equal(toChapterId(id), "wwzq61b2n:x:ub6ththpyyzj:ch0370.2");
  assert.equal(fromChapterId(toChapterId(id)), id);
});

void test("pasted links name the title, including the previous site's", () => {
  assert.equal(parseMangaIdFromUrl("https://toonkotsu.com/manga/wd84ze5xk"), "wd84ze5xk");
  assert.equal(
    parseMangaIdFromUrl("https://toonkotsu.com/read/wd84ze5xk~x~abc~ch0001"),
    "wd84ze5xk",
  );
  assert.equal(parseMangaIdFromUrl("https://toonkotsu.com/title/ab1c2"), "ab1c2");
  assert.equal(parseMangaIdFromUrl("Solo Leveling"), undefined);
});

void test("creator slugs keep letters and digits within each word", () => {
  assert.equal(creatorSlug("Akio Tanaka"), "akio-tanaka");
  assert.equal(creatorSlug("akio-tanaka"), "akio-tanaka");
  assert.equal(creatorSlug("O'Malley, Bryan Lee"), "omalley-bryan-lee");
});

void test("a text row is skipped by its UTF-8 length, even with the next row on its line", () => {
  const text = "日本語";
  const payload = `1:T${(9).toString(16)},${text}2:{"id":"a","flag":"$undefined"}\n3:HL["x"]\n`;
  assert.deepEqual(parseFlight(payload), [{ id: "a" }]);
  assert.equal(text.length, 3);
});

void test("the title payload is asked for with the cookie the site's pages want", async () => {
  const asked: {
    url: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
  }[] = [];
  const page = '1:{"id":"wd84ze5xk"}\n';
  Object.assign(globalThis, {
    Application: {
      scheduleRequest: async (request: (typeof asked)[number]) => {
        asked.push(request);
        // What the site answers without its cookie: a script that sets it and reloads.
        const body =
          request.cookies?.tkv === "1"
            ? page
            : '<script>document.cookie="tkv=1;path=/";location.reload()</script>';
        return [{ status: 200, url: request.url, headers: {} }, body];
      },
      arrayBufferToUTF8String: (body: string) => body,
    },
  });
  const { fetchTitlePayload } = await import("../../src/Toonkotsu/network");
  const payload = await fetchTitlePayload("wd84ze5xk");
  assert.deepEqual(parseFlight(payload), [{ id: "wd84ze5xk" }]);
  assert.equal(asked[0]?.url, "https://toonkotsu.com/manga/wd84ze5xk?_rsc=1");
  assert.equal(asked[0]?.headers?.rsc, "1");
});

void test("cards follow the ratings, types, blocked tags and blocked publishers", () => {
  const card = { id: "a", title: "A", originalLanguage: "ko", tagNames: ["Action"] };
  assert.ok(allows(card, settings));
  assert.ok(!allows({ ...card, adult: true }, settings));
  assert.ok(allows({ ...card, adult: true }, { ...settings, ratings: ["erotica"] }));
  assert.ok(!allows(card, { ...settings, origins: ["ja"] }));
  assert.ok(!allows(card, { ...settings, tags: new Set(["action"]) }));
  assert.ok(
    !allows({ ...card, publisher: "Tapas" }, { ...settings, publishers: new Set(["Tapas"]) }),
  );
  // The site reads any language it does not name as a comic.
  assert.ok(allows({ ...card, originalLanguage: "fr" }, { ...settings, origins: ["en"] }));
});

void test("featured items carry rank and type above, genres below, rating and reads beside", () => {
  const item = toFeaturedItem(
    {
      id: "a",
      title: "A",
      originalLanguage: "ko",
      rating: 7.43,
      follows: 22580,
      tagNames: ["Gore", "Action", "Drama", "Fantasy", "Romance"],
    },
    settings,
    new Set(["Action", "Drama", "Fantasy", "Romance"]),
    3,
  );
  assert.deepEqual(item, {
    type: "featuredCarouselItem",
    mangaId: "a",
    title: "A",
    imageUrl: "https://toonkotsu.com/icon.png",
    supertitle: "#3 • Manhwa",
    summary: "Action • Drama • Fantasy",
    infoItems: [
      { symbol: "star.fill", text: "7.4" },
      { symbol: "eye.fill", text: "22.6K" },
    ],
    contentRating: "SAFE",
  });
});

const entry = (id: string, number: string | null, extra: object = {}) => ({
  id: `wd84ze5xk~x~${id}`,
  number,
  pages: 10,
  date: "2026-12-01T00:00:00Z",
  groups: ["Group A"],
  ...extra,
});

// The site lists chapters oldest first, as `/api/chapters` did on 2026-12-12.
void test("chapters come newest first, with their volumes, groups and dates", () => {
  const chapters = parseChapters(
    {
      chapters: [
        entry("os", null, { title: "Special" }),
        entry("c1", "1", { groups: ["Group A", "Group B"] }),
        entry("c2", "2", { volume: "1", title: "Two" }),
      ],
    },
    sourceManga,
    { blocked: new Set(), deduplicate: false, hidden: false },
  );
  assert.deepEqual(
    chapters.map(({ chapterId, chapNum, volume, title, version, sortingIndex }) => [
      chapterId,
      chapNum,
      volume,
      title,
      version,
      sortingIndex,
    ]),
    [
      ["wd84ze5xk:x:c2", 2, 1, "Two", "Group A", 3],
      ["wd84ze5xk:x:c1", 1, 0, undefined, "Group A & Group B", 2],
      ["wd84ze5xk:x:os", 0, 0, "Special", "Group A", 1],
    ],
  );
  assert.equal(chapters[0]?.publishDate?.toISOString(), "2026-12-01T00:00:00.000Z");
});

void test("hidden uploads follow their listed chapter only when asked for", () => {
  const response = {
    chapters: [
      entry("c1", "1", { also: ["wd84ze5xk~x~c1", "wd84ze5xk~x~h1", "wd84ze5xk~x~c2"] }),
      entry("c2", "2", { also: ["wd84ze5xk~x~h1", "wd84ze5xk~x~h2"] }),
    ],
  };
  const rows = (hidden: boolean) =>
    parseChapters(response, sourceManga, { blocked: new Set(), deduplicate: false, hidden }).map(
      ({ chapterId, chapNum, version, sortingIndex }) => [
        chapterId,
        chapNum,
        version,
        sortingIndex,
      ],
    );
  assert.deepEqual(rows(false), [
    ["wd84ze5xk:x:c2", 2, "Group A", 2],
    ["wd84ze5xk:x:c1", 1, "Group A", 1],
  ]);
  // A listed upload is never repeated, and a hidden one shared by two chapters appears once.
  assert.deepEqual(rows(true), [
    ["wd84ze5xk:x:h2", 2, "Hidden Upload", 4],
    ["wd84ze5xk:x:c2", 2, "Group A", 3],
    ["wd84ze5xk:x:h1", 1, "Hidden Upload", 2],
    ["wd84ze5xk:x:c1", 1, "Group A", 1],
  ]);
});

void test("an official release is credited with a check mark, not in brackets", () => {
  const credit = (groups: string[]) =>
    parseChapters({ chapters: [entry("c1", "1", { groups })] }, sourceManga, {
      blocked: blockedGroupKeys(["Group B"]),
      deduplicate: false,
      hidden: false,
    })[0]?.version;
  assert.equal(credit(["VIZ Media (Official)"]), "VIZ Media ✓");
  assert.equal(credit(["Group A", "Kodansha (official)"]), "Group A & Kodansha ✓");
  assert.equal(creditOf(entry("c1", "1", { groups: ["Group A"] })), "Group A");
  // The block list still matches the official upload.
  assert.equal(credit(["Group B (Official)"]), undefined);
});

// `/api/browse` gave Black Clover `chapters: 393` and no latest chapter on 2026-12-12.
void test("cards show the newest chapter, and a count only when the site gave no chapter", () => {
  const card = { id: "a", title: "A", rating: 7.45, chapters: 393 };
  assert.equal(
    toSearchResult({ ...card, latest: { id: "x", label: "Ch. 393" } }, settings).subtitle,
    "Ch. 393 • ★ 7.5",
  );
  assert.equal(
    toSearchResult({ ...card, latest: { id: "x", label: "Ch. 0" } }, settings).subtitle,
    "Ch. 0 • ★ 7.5",
  );
  assert.equal(toSearchResult(card, settings).subtitle, "393 Chs • ★ 7.5");
});

void test("deduplicating keeps the site's first upload, or another group's when it is blocked", () => {
  const response = {
    chapters: [
      entry("a1", "1", { alt: true }),
      entry("b1", "1", { groups: ["Group B (Official)"] }),
      entry("b2", "2", { groups: ["Group B"], alt: true }),
      entry("a2", "2"),
    ],
  };
  const ids = (blocked: string[], deduplicate: boolean) =>
    parseChapters(response, sourceManga, {
      blocked: blockedGroupKeys(blocked),
      deduplicate,
      hidden: false,
    }).map(({ chapterId }) => chapterId.split(":").pop());
  assert.deepEqual(ids([], true), ["a2", "b1"]);
  assert.deepEqual(ids(["group b"], true), ["a2", "a1"]);
  assert.deepEqual(ids(["Group B"], false), ["a2", "a1"]);
});

void test("a joint credit is hidden only when every group in it is blocked", () => {
  const response = { chapters: [entry("x", "1", { groups: ["Group A & Group B"] })] };
  const count = (blocked: string[]) =>
    parseChapters(response, sourceManga, {
      blocked: blockedGroupKeys(blocked),
      deduplicate: false,
      hidden: false,
    }).length;
  assert.equal(count(["Group A"]), 1);
  assert.equal(count(["Group A", "Group B"]), 0);
});

void test("numbering that restarts each volume keeps the same number in two volumes", () => {
  const chapters = parseChapters(
    {
      numbersReset: true,
      chapters: [
        entry("v1c1", "1", { volume: "1" }),
        entry("v1c2", "2.5", { volume: "1" }),
        entry("v2c1", "1", { volume: "2" }),
        entry("v2c2", "2.5", { volume: "2" }),
        entry("next", "1"),
      ],
    },
    sourceManga,
    { blocked: new Set(), deduplicate: true, hidden: false },
  );
  // The app would otherwise group each volume's chapter 1 as versions of one chapter.
  assert.deepEqual(
    chapters.map(({ chapNum, volume }) => [chapNum, volume]),
    [
      [1.003, 0],
      [2.5002, 2],
      [1.002, 2],
      [2.5, 1],
      [1, 1],
    ],
  );
});

void test("numbers that do not restart keep their value in every volume", () => {
  const chapters = parseChapters(
    { chapters: [entry("a", "1", { volume: "1" }), entry("b", "1", { volume: "2" })] },
    sourceManga,
    { blocked: new Set(), deduplicate: false, hidden: false },
  );
  assert.deepEqual(
    chapters.map(({ chapNum }) => chapNum),
    [1, 1],
  );
});

void test("the title page payload gives the card, its tags and its staff", () => {
  const card = {
    id: "wd84ze5xk",
    title: "Gamecock",
    native: "軍鶏",
    authors: ["Akio Tanaka"],
    artists: ["Akio Tanaka"],
    status: "completed",
    rating: 7.72,
    follows: 574,
    originalLanguage: "ja",
    tagNames: ["Action", "Sports", "Sports"],
    editions: { o: "287bc740" },
  };
  const staff = [
    "$",
    "ul",
    null,
    {
      "aria-label": "Staff",
      children: [
        [
          "$",
          "li",
          null,
          {
            children: [
              ["$", "img", null, { src: "/api/portrait/wd84ze5xk/s0" }],
              ["$", "a", null, { href: "/author/akio-tanaka", children: "Akio Tanaka" }],
              ["$", "span", null, { children: "Story & Art" }],
            ],
          },
        ],
      ],
    },
  ];
  const payload = [
    `1:${JSON.stringify({ card })}`,
    `2:${JSON.stringify({ id: card.id, contentRating: "suggestive", rank: { place: 12 } })}`,
    `3:${JSON.stringify({ text: " A synopsis. " })}`,
    `4:${JSON.stringify({
      tags: [
        { name: "Boxing", spoiler: false },
        { name: "Twist", spoiler: true },
      ],
    })}`,
    `5:${JSON.stringify(staff)}`,
  ].join("\n");
  const { mangaId, mangaInfo } = parseMangaDetails(payload, card.id, {
    settings,
    spoilers: false,
    tags: [{ id: "1", name: "Action", group: "genre" }],
    covers: [],
  });
  assert.equal(mangaId, card.id);
  assert.equal(mangaInfo.primaryTitle, "Gamecock");
  assert.deepEqual(mangaInfo.secondaryTitles, ["軍鶏"]);
  assert.equal(mangaInfo.synopsis, "A synopsis.");
  assert.equal(mangaInfo.contentRating, "MATURE");
  assert.equal(mangaInfo.rating, 0.772);
  assert.equal(mangaInfo.isWebtoon, false);
  assert.equal(
    mangaInfo.thumbnailUrl,
    "https://img.toonkotsu.com/api/cover/wd84ze5xk/ed-o-287bc740.webp?s=512",
  );
  assert.deepEqual(mangaInfo.additionalInfo, { Rank: "#12", Reads: "574" });
  assert.deepEqual(
    mangaInfo.tagGroups?.map(({ id, tags }) => [id, tags.map(({ title }) => title)]),
    [
      ["genre", ["Action"]],
      ["theme", ["Sports"]],
      ["detailed", ["Boxing"]],
    ],
  );
  assert.deepEqual(mangaInfo.extras, [
    {
      type: "staff",
      id: "author",
      title: "Staff",
      items: [
        {
          id: "akio-tanaka",
          staff: {
            title: "Akio Tanaka",
            imageUrl: "https://img.toonkotsu.com/api/portrait/wd84ze5xk/s0",
            subtitle: "Story & Art",
          },
        },
      ],
    },
  ]);
});

void test("a title the site does not have is an error, not an empty page", () => {
  assert.throws(
    () =>
      parseMangaDetails('1:{"error":true}', "wd84ze5xk", {
        settings,
        spoilers: false,
        tags: [],
        covers: [],
      }),
    /did not return this title/,
  );
});

void test("a tall page draws every shifted copy before the slices it copies", () => {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="3000">',
    '<image id="s0" x="0" y="0" width="800" height="1500" href="data:image/webp;base64,AAA"/>',
    '<image id="s1" x="0" y="1500" width="800" height="1500" href="data:image/webp;base64,BBB"/>',
    '<use href="#s0" y="2"/>',
    "</svg>",
  ].join("");
  const { width, height, draws } = parseSlices(svg);
  assert.equal(width, 800);
  assert.equal(height, 3000);
  assert.deepEqual(
    draws.map(({ id, y, href }) => [id, y, href]),
    [
      ["s0", 2, "data:image/webp;base64,AAA"],
      ["s0", 0, "data:image/webp;base64,AAA"],
      ["s1", 1500, "data:image/webp;base64,BBB"],
    ],
  );
});

void test("detailed tags are read from their kind's chips", () => {
  const html = [
    '<a data-baka-link="12" data-rated="0"><span class="tag-name">Rock &amp; Roll</span></a>',
    '<a data-baka-link="13" data-rated="2"><span class="tag-name"> Nudity </span></a>',
    '<a data-baka-link="14" data-rated="0"></a>',
  ].join("");
  assert.deepEqual(parseDetailedTags(cheerio.load(html)), [
    { id: "12", rated: 0, title: "Rock & Roll" },
    { id: "13", rated: 2, title: "Nudity" },
  ]);
});

void test("a hidden upload's pages are counted from where the image host stops", async () => {
  const { countPages } = await import("../../src/Toonkotsu/network");
  const asked: number[] = [];
  const count = async (pages: number, guess: number) => {
    asked.length = 0;
    Object.assign(globalThis, {
      Application: {
        scheduleRequest: async ({ url }: { url: string }) => {
          const index = Number(url.split("/").pop());
          asked.push(index);
          return [{ url, status: index < pages ? 200 : 404, headers: {} }, new ArrayBuffer(0)];
        },
      },
    });
    return countPages("wd84ze5xk~x~h1", guess);
  };
  assert.equal(await count(12, 12), 12);
  assert.equal(asked.length, 3, "a right guess costs one round");
  assert.equal(await count(37, 12), 37);
  assert.equal(await count(5, 12), 5);
  assert.equal(await count(1, 1), 1);
  assert.equal(await count(0, 12), 0, "an upload with no first page is gone");
});
