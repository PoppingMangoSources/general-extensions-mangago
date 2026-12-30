/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */
import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import test from "node:test";

import type { Chapter, Request, SourceManga } from "@paperback/types";

import {
  SEAL_KEY,
  SECTIONS,
  SECTION_DEFINITIONS,
  SIGN_KEY,
  type PageMetadata,
} from "../../src/YaoiMe/models";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/src/YaoiMe/forms.ts"))
      return {
        format: "module",
        shortCircuit: true,
        source: Reflect.apply(stripTypeScriptTypes, undefined, [
          readFileSync(new globalThis.URL(url), "utf8"),
          { mode: "transform", sourceUrl: url },
        ]),
      };
    return nextLoad(url, context);
  },
});

const seal = (hashes: string[]): string => {
  const salt = Buffer.alloc(16, 7);
  const iv = Buffer.alloc(12, 9);
  const key = createHash("sha256")
    .update(Buffer.concat([Buffer.from(SEAL_KEY, "hex"), salt]))
    .digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const text = Buffer.concat([cipher.update(JSON.stringify({ p: hashes })), cipher.final()]);
  return Buffer.concat([salt, iv, text, cipher.getAuthTag()]).toString("base64url");
};

const flight = (data: unknown): string =>
  `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(data))}])</script>`;

const titlePage = `<main><h1>Name</h1><dl><dt>Published</dt><dd>Jun 2023</dd><dt>Publishers</dt><dd>Lezhin US</dd></dl>
  <section><h2>More by <!-- -->F</h2><div><div class="min-w-0"><a title="Other" href="/series/2/other"><img src="/i/c/b?w=260"></a><a class="card-title" href="/series/2/other">Other</a><div class="card-facts"><span>Manhwa</span></div></div></div></section>
  <section><div class="section-head"><h2>Readers also recommend</h2></div><p>No recommendations yet.</p></section>
  <h2>You might like</h2><div><a title="Similar" href="/series/3/similar"><img src="/i/c/c?w=200"></a></div></main>${flight(
    {
      groups: [
        {
          label: "Bonus 7",
          num: 164,
          numReal: 1,
          extra: true,
          variants: [{ s: 5, id: 30, lang: "en" }],
        },
        {
          label: "Ch.17.5",
          num: 17.5,
          numReal: 1,
          extra: true,
          variants: [{ s: 5, id: 29, lang: "en" }],
        },
        {
          label: "Ch.2",
          num: 2,
          numReal: 1,
          variants: [
            { s: 5, id: 20, lang: "EN", d: 1 },
            { s: 6, id: 21, lang: "en" },
          ],
        },
        { label: "Ch.1", num: 1, numReal: 1, variants: [{ s: 5, id: 10, lang: "en", d: 1 }] },
      ],
      sources: { 5: "first", 6: "second" },
    },
  )}`;

const manga = { mangaId: "/series/1/name" } as SourceManga;
const chapter = { chapterId: "/chapter/5199/5974569", sourceManga: manga } as Chapter;

const settingsOf = (request: Request | undefined) =>
  JSON.parse(decodeURIComponent(request?.cookies?.["yf.settings"] ?? "")) as Record<
    string,
    unknown
  >;

const load = async (
  t: test.TestContext,
  answer: (request: Request) => { status?: number; body: string },
) => {
  const requests: Request[] = [];
  const state: Record<string, unknown> = {};
  let slept = 0;
  Object.defineProperty(globalThis, "Application", {
    configurable: true,
    value: {
      decodeHTMLEntities: (value: string) => value,
      getState: (key: string) => state[key],
      setState: (value: unknown, key: string) => (state[key] = value),
      Selector: (_: unknown, method: string) => method,
      getDefaultUserAgent: async () => "test agent",
      sleep: async () => {
        slept++;
      },
      arrayBufferToUTF8String: (buffer: ArrayBuffer) => new TextDecoder().decode(buffer),
      base64Encode: (value: ArrayBuffer) => Buffer.from(value).toString("base64"),
      base64Decode: (value: string) => new Uint8Array(Buffer.from(value, "base64")).buffer,
      scheduleRequest: async (request: Request) => {
        requests.push(request);
        const { status = 200, body } = answer(request);
        return [{ status }, new TextEncoder().encode(body).buffer];
      },
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, "Application"));
  const { YaoiMe } = await import("../../src/YaoiMe/main");
  await YaoiMe.cloudflareBypassCompleted({ url: "https://yaoi.me", method: "GET" }, [], {});
  return { YaoiMe, requests, state, slept: () => slept };
};

void test("a chapter opens with one signed request, and its sealed pages come out in order", async (t) => {
  const { YaoiMe, requests } = await load(t, () => ({
    body: JSON.stringify({
      chapter: {
        pages: [
          { hash: "x", w: 720 },
          { hash: "x", w: 800 },
          { hash: "x", w: 1600 },
        ],
        sealed: seal(["one", "two", "three"]),
      },
    }),
  }));
  const details = await YaoiMe.getChapterDetails(chapter);
  assert.deepEqual("pages" in details && details.pages, [
    "https://yaoi.me/i/p/one?w=720",
    "https://yaoi.me/i/p/two?w=1000",
    "https://yaoi.me/i/p/three",
  ]);
  assert.equal(requests.length, 1);
  const path = "/api/reader/chapter?s=5199&c=5974569";
  assert.equal(requests[0].url, `https://yaoi.me${path}`);
  const time = requests[0].headers?.["x-yf-t"];
  assert.ok(Math.abs(Date.now() - Number(time)) < 60_000);
  assert.equal(
    requests[0].headers?.["x-yf-s"],
    createHmac("sha256", Buffer.from(SIGN_KEY, "hex"))
      .update(`${path} ${time}`)
      .digest("base64url"),
  );
});

void test("a refused or incomplete chapter says so instead of opening", async (t) => {
  let body = JSON.stringify({ error: "This chapter was removed." });
  const { YaoiMe } = await load(t, () => ({ status: 410, body }));
  await assert.rejects(YaoiMe.getChapterDetails(chapter), /This chapter was removed\./);
  body = "<html>Bad gateway</html>";
  await assert.rejects(YaoiMe.getChapterDetails(chapter), /status 410/);
  body = JSON.stringify({ chapter: { pages: [{ hash: "a", w: 720 }, { w: 720 }] } });
  await assert.rejects(YaoiMe.getChapterDetails(chapter), /every page/);
});

void test("covers and pages do not wait in the request limit", async (t) => {
  const { slept } = await load(t, () => ({ body: "" }));
  const { YaoiMeRateLimiter } = await import("../../src/YaoiMe/network");
  const limiter = new YaoiMeRateLimiter("test", {
    numberOfRequests: 5,
    bufferInterval: 2,
    ignoreImages: true,
  });
  for (let index = 0; index < 60; index++) {
    await limiter.interceptRequest({
      url: `https://yaoi.me/i/p/hash${index}?w=720`,
      method: "GET",
    });
    await limiter.interceptRequest({
      url: `https://yaoi.me/i/c/hash${index}?w=720`,
      method: "GET",
    });
  }
  assert.equal(slept(), 0);
  for (let index = 0; index < 6; index++)
    await limiter.interceptRequest({ url: "https://yaoi.me/browse", method: "GET" });
  assert.ok(slept() > 0);
});

void test("a challenge on the reader API is passed on the site's own page", async (t) => {
  await load(t, () => ({ body: "" }));
  const { YaoiMeInterceptor } = await import("../../src/YaoiMe/network");
  const challenge = (url: string) =>
    new YaoiMeInterceptor("test").interceptResponse(
      { url, method: "GET" },
      { url, status: 403, headers: { "cf-mitigated": "challenge" }, cookies: [] },
      new ArrayBuffer(0),
    );
  await assert.rejects(
    challenge("https://yaoi.me/api/reader/chapter?s=1&c=2"),
    (error: unknown) => {
      assert.equal(Reflect.get(Object(error), "resolutionRequest")?.url, "https://yaoi.me");
      return true;
    },
  );
  await assert.rejects(challenge("https://yaoi.me/series/1/name"), (error: unknown) => {
    assert.equal(
      Reflect.get(Object(error), "resolutionRequest")?.url,
      "https://yaoi.me/series/1/name",
    );
    return true;
  });
});

void test("a title page answers details and its chapters once, then is asked for again", async (t) => {
  const { YaoiMe, requests } = await load(t, () => ({ body: titlePage }));
  const { mangaInfo } = await YaoiMe.getMangaDetails(manga.mangaId);
  assert.deepEqual(mangaInfo.additionalInfo, { Published: "Jun 2023", Publishers: "Lezhin US" });
  assert.deepEqual(mangaInfo.extras, [
    {
      type: "relation",
      id: "same_author",
      title: "More by F",
      items: [
        {
          id: "/series/2/other",
          title: "Other",
          imageUrl: "https://yaoi.me/i/c/b?w=720",
          subtitle: "Manhwa",
        },
      ],
    },
    {
      type: "relation",
      id: "similar",
      title: "You might like",
      items: [
        { id: "/series/3/similar", title: "Similar", imageUrl: "https://yaoi.me/i/c/c?w=720" },
      ],
    },
  ]);
  const chapters = await YaoiMe.getChapters(manga);
  assert.equal(requests.length, 1);
  assert.deepEqual(
    chapters.map(({ chapterId, chapNum, title }) => [chapterId, chapNum, title]),
    [
      ["/chapter/5/30", -1, "Bonus 7"],
      ["/chapter/5/29", 17.5, undefined],
      // The upload that no longer opens gives way to the one that does, and stays when alone.
      ["/chapter/6/21", 2, undefined],
      ["/chapter/5/10", 1, undefined],
    ],
  );
  await YaoiMe.getChapters(manga);
  assert.equal(requests.length, 2);
});

void test("the home page is asked only for the rows shown, once, and latest carries on in browse", async (t) => {
  const row = (id: number) =>
    `<div class="relative flex"><a class="tile" href="/series/${id}/work"><img src="/i/c/a"></a><div class="min-w-0"><a class="card-title" href="/series/${id}/work">Work ${id}</a><a href="/chapter/${id}/9">Ch.3</a></div></div>`;
  const { YaoiMe, requests, state } = await load(t, ({ url }) => ({
    body: url.includes("/browse")
      ? `<div>${row(1)}${row(2)}</div>`
      : `<div class="section-head"><h2>Latest releases</h2></div><div>${row(1)}</div>`,
  }));
  state.yaoime_visible_sections = ["latest", "popular", "genres"];
  const sections = await YaoiMe.getDiscoverSections();
  await Promise.all(sections.map((entry) => YaoiMe.getDiscoverSectionItems(entry, undefined)));
  assert.equal(requests.length, 1);
  assert.deepEqual(settingsOf(requests[0]).home, [
    "popular",
    "latest",
    "-binge",
    "-trending",
    "-top-rated",
    "-bookmarked",
    "-hidden-gems",
    "-talked",
    "-rising",
    "-continue",
    "-reviews",
    "-creators",
    "-about",
  ]);
  const latest = SECTION_DEFINITIONS[SECTIONS.LATEST];
  const first = await YaoiMe.getDiscoverSectionItems(latest, undefined);
  const more = await YaoiMe.getDiscoverSectionItems(
    latest,
    first.metadata as PageMetadata | undefined,
  );
  assert.match(requests.at(-1)!.url, /\/browse\?.*sort=update/);
  assert.deepEqual(
    more.items.map((item) => "mangaId" in item && item.mangaId),
    ["/series/2/work"],
  );
});

void test("what the settings hide stays out of a search unless the search asks for it", async (t) => {
  const { YaoiMe, requests, state } = await load(t, () => ({ body: "" }));
  state.yaoime_hidden_genres = ["Drama", "School%20Life"];
  state.yaoime_hidden_tags = ["full color", "Omegaverse", "horror"];
  state.yaoime_content_types = ["manhwa"];
  state.yaoime_title_language = "romaji";
  await YaoiMe.getSearchResults({ title: "" }, undefined);
  let params = new globalThis.URL(requests.at(-1)!.url).searchParams;
  assert.equal(params.get("without"), "Drama,School Life,Horror");
  assert.equal(params.get("withoutTags"), "full color,Omegaverse");
  assert.equal(params.get("type"), "manhwa");
  assert.equal(params.has("content"), false, "every rating chosen is no rating filter");
  await YaoiMe.getSearchResults(
    {
      title: "",
      metadata: {
        genres: { Drama: "included" },
        tags: { "Full%20Color": "included" },
        types: ["novel"],
        languages: ["es"],
      },
    },
    undefined,
  );
  params = new globalThis.URL(requests.at(-1)!.url).searchParams;
  assert.equal(params.get("genre"), "Drama");
  assert.equal(params.get("without"), "School Life,Horror");
  assert.equal(params.get("tags"), "Full Color");
  assert.equal(params.get("withoutTags"), "Omegaverse");
  assert.equal(params.get("type"), "novel");
  assert.deepEqual(settingsOf(requests.at(-1)), {
    chapterLangs: ["es"],
    hiddenRatings: [],
    hiddenTags: [],
    hiddenTypes: [],
    officialOnly: false,
    titleLang: "romaji",
  });
  await assert.rejects(YaoiMe.getMangaDetails("/series/1/name"), /No title found/);
  const settings = settingsOf(requests.at(-1));
  assert.deepEqual(settings.hiddenTags, [
    "drama",
    "school life",
    "full color",
    "omegaverse",
    "horror",
  ]);
  assert.equal((settings.hiddenTypes as string[]).includes("manhwa"), false);
  assert.equal((settings.hiddenTypes as string[]).length, 6);
});
