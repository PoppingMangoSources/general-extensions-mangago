// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import test from "node:test";

import { CloudflareError, type Chapter, type Request, type Response } from "@paperback/types";

import { SAFE_ID, unsafeIds } from "./helpers/ids";
import { interceptorIds, requestApp } from "./helpers/requests";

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
const answerWith = (answers: unknown[], webViewResult?: string, state: object = {}) => {
  const requests: Request[] = [];
  const sleeps: number[] = [];
  const webViews: WebView[] = [];
  Object.assign(globalThis, {
    Application: {
      getState: (key: string) => state[key as keyof typeof state],
      setState: () => {},
      getDefaultUserAgent: async () => "test",
      decodeHTMLEntities: (value: string) => value,
      arrayBufferToUTF8String: (body: string) => body,
      ...requestApp(async (request: Request) => {
        requests.push(request);
        const answer = answers[requests.length - 1] ?? answers.at(-1);
        if (answer instanceof Error) throw answer;
        const head = { status: 200, headers: {}, cookies: [] } as unknown as Response;
        if (typeof answer === "number") return [{ ...head, status: answer }, "error page"];
        if (Array.isArray(answer)) return [{ ...head, ...answer[0] }, answer[1]];
        return [head, typeof answer === "string" ? answer : JSON.stringify(answer)];
      }),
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
const { mainInterceptor, mainRateLimiter, makeRequest } =
  await import("../../src/AllManga/network");
// The rate limiter is left out, so that only its own test waits
mainInterceptor.registerInterceptor();
const { SearchForm } = await import("../../src/AllManga/forms/search");
const { SettingsForm } = await import("../../src/AllManga/forms/settings");
const { parseChapters, parseMangaDetails, parseMangaList, parsePages, parsePopular, parseRelated } =
  await import("../../src/AllManga/parsers");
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
    JSON.stringify({ data: { chaptersForRead: { edges: [own] } } }),
  );
  assert.deepEqual(await pagesOf(), [pageUrl]);
  assert.deepEqual(
    requests.map((request) => request.url),
    ["https://api.mkissa.net/api", "https://mkissa.to/manga"],
  );
  assert.deepEqual(sleeps, []);
  assert.equal(webViews[0]?.source.baseUrl, "https://mkissa.to/manga");
  assert.match(webViews[0]?.source.html ?? "", /"\/manga\/gyybhSytWofr4wyGp\/chapter-353-sub"/);
  assert.match(webViews[0]?.source.html ?? "", /parserKey = "__pin"/);
  assert.doesNotMatch(webViews[0]?.source.html ?? "", /fetch\(location\.href\)/);
});

void test("the web view loads the site's page itself when the request for it fails", async () => {
  for (const failed of [522, new Error("The request timed out.")]) {
    const { webViews } = answerWith(
      [failure("NEED_CAPTCHA"), failed],
      JSON.stringify({ data: { chaptersForRead: { edges: [own] } } }),
    );
    assert.deepEqual(await pagesOf(), [pageUrl]);
    assert.equal(webViews[0]?.source.baseUrl, "https://mkissa.to/manga");
    assert.match(webViews[0]?.source.html ?? "", /fetch\(location\.href\)/);
    assert.doesNotMatch(webViews[0]?.source.html ?? "", /error page/);
  }
});

void test("a Cloudflare challenge on the site's page is left to the app", async () => {
  const challenge = [{ status: 403, headers: { "cf-mitigated": "challenge" } }, "Just a moment..."];
  const { webViews } = answerWith([failure("NEED_CAPTCHA"), challenge]);
  await assert.rejects(AllManga.getChapterDetails(chapter), (error) => {
    assert.ok(error instanceof CloudflareError);
    assert.equal(error.resolutionRequest.url, "https://mkissa.to/manga");
    return true;
  });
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

void test("a rejected query keeps the API's explanation", async () => {
  const rejected = JSON.stringify({ errors: [{ message: 'Cannot query field "nope".' }] });
  answerWith([[{ status: 400 }, rejected]]);
  await assert.rejects(
    AllManga.getChapterDetails(chapter),
    /failed with status 400: Cannot query field .*nope/,
  );
  answerWith([522]);
  await assert.rejects(AllManga.getChapterDetails(chapter), /failed with status 522$/);
});

void test("the rate limiter stays registered, and doesn't slow down opening Discover", async () => {
  const { sleeps } = answerWith([{ data: {} }]);
  await AllManga.initialise();
  assert.deepEqual(interceptorIds(), ["rateLimiter", "cookie_store", "interceptor"]);
  const requests = (count: number) =>
    Promise.all(
      Array.from({ length: count }, () =>
        makeRequest({ url: "https://api.mkissa.net/api", method: "POST" }),
      ),
    );
  await requests(9);
  assert.equal(sleeps.length, 0);
  await requests(1);
  assert.equal(sleeps.length, 1, "10 requests fill the second");
  mainRateLimiter.unregisterInterceptor();
});

const readPages = (edges: unknown[], quality?: string) => {
  answerWith([], undefined, { "allmanga-image-quality": quality });
  return parsePages(JSON.stringify({ data: { chaptersForRead: { edges } } }));
};

void test("the site's own server is chosen over mirrors, which are often dead", () => {
  const dead = {
    streamerId: "mangalife",
    pictureUrlHead: "scans.example",
    pictureUrls: ["1.png"],
  };
  const mirror = { streamerId: "weebcent", pictureUrls: [{ url: "https://hot.example/1.png" }] };
  assert.deepEqual(readPages([dead, mirror, own]), [pageUrl]);
  assert.deepEqual(readPages([own], "800"), [
    `https://wp.youtube-anime.com/ytimgf.youtube-anime.com/${page}?w=800`,
  ]);
  assert.deepEqual(readPages([{ ...own, pictureUrls: [] }, mirror]), ["https://hot.example/1.png"]);
  assert.deepEqual(readPages([dead]), ["https://scans.example/1.png"]);
  const signed = { streamerId: "weebcent", pictureUrls: ["https://hot.example/1.png?key=a"] };
  assert.deepEqual(readPages([signed], "480"), [
    "https://wp.youtube-anime.com/hot.example/1.png?key=a&w=480",
  ]);
  assert.throws(() => readPages([]), /No pages found/);
});

const detail = {
  _id: "a",
  name: "A",
  authors: ["Kobayashi Keyaki", "Hirukuma"],
  genres: ["Slice of Life"],
  tags: ["format:long_strip", "Boys Love", "theme:boys_love", "College life", "Girls' Work!"],
};

const details = (extra: object) =>
  parseMangaDetails(JSON.stringify({ data: { manga: { ...detail, ...extra } } })).mangaInfo;

void test("a tag is shown by name and searches for exactly what the site calls it", async () => {
  const tags = details({}).tagGroups?.[0]?.tags ?? [];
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
  assert.equal(details({}).author, "Kobayashi Keyaki, Hirukuma");
  assert.equal(details({ authors: [] }).author, undefined);
  assert.equal(details({}).isWebtoon, true);
  assert.equal(details({ tags: [], type: "Manhwa" }).isWebtoon, true);
  assert.equal(details({ tags: [], type: "Manga" }).isWebtoon, false);
  assert.equal(details({ tags: null, type: null }).isWebtoon, false);
  assert.throws(() => parseMangaDetails('{"data":{"manga":null}}'), /No title found/);
});

void test("details keep the English name first and rate by genre", () => {
  const info = details({
    englishName: "B",
    nativeName: "D",
    altNames: [" C ", "A", "D", ""],
    status: "Releasing",
  });
  assert.equal(info.primaryTitle, "B");
  assert.deepEqual(info.secondaryTitles, ["A", "D", "C"]);
  assert.equal(info.status, "Ongoing");
  assert.equal(details({ status: null }).status, "Unknown");
  assert.equal(details({}).contentRating, "SAFE");
  assert.equal(details({ genres: ["Ecchi"] }).contentRating, "MATURE");
  assert.equal(details({ genres: ["Ecchi", "Smut"] }).contentRating, "ADULT");
});

void test("a list card carries its latest chapter and reads the update time as UTC", () => {
  const sub = { year: 2026, month: 11, date: 22, hour: 21, minute: 5, second: 10 };
  const card = {
    _id: "a",
    name: "A",
    thumbnail: "mcovers/a.jpg",
    availableChaptersDetail: { sub: ["12.5", "12"] },
    lastChapterDate: { sub },
  };
  const read = (edge: object) =>
    parseMangaList(JSON.stringify({ data: { mangas: { edges: [edge] } } }))[0];
  assert.equal(read(card)?.latestChapter, "12.5");
  assert.equal(read(card)?.publishDate?.toISOString(), "2026-12-22T21:05:10.000Z");
  assert.equal(
    read(card)?.imageUrl,
    "https://wp.youtube-anime.com/aln.youtube-anime.com/mcovers/a.jpg?w=250",
  );
  assert.equal(read({ ...card, lastChapterDate: null })?.publishDate, undefined);
  assert.throws(() => read({ name: "A" }), /without an ID/);
});

void test("a popular list counts entries the site has removed, so paging goes on", () => {
  const recommendations = [
    { anyCard: null },
    { anyCard: { _id: "a", name: "A", score: 8.16 }, pageStatus: { views: "1234567" } },
  ];
  const { mangas, count } = parsePopular(
    JSON.stringify({ data: { queryPopular: { recommendations } } }),
  );
  assert.equal(count, 2);
  assert.deepEqual(
    mangas.map((manga) => [manga.mangaId, manga.score, manga.views]),
    [["a", "8.2", "1.2M"]],
  );
});

void test("chapters are in order, with only real titles", () => {
  const episodeInfos = [
    {
      episodeIdNum: 2,
      notes: "[S2] ep. 2 - The Duel",
      uploadDates: { sub: "2026-12-22T21:05:10Z" },
    },
    { episodeIdNum: 1, notes: "ep. 1" },
  ];
  const chapters = parseChapters(
    JSON.stringify({
      data: { manga: { availableChaptersDetail: { sub: ["2", "1.5", "1"] } }, episodeInfos },
    }),
  );
  assert.deepEqual(
    chapters.map((c) => [
      c.chapterId,
      c.chapNum,
      c.title,
      c.sortingIndex,
      c.publishDate?.getUTCDate(),
    ]),
    [
      ["1", 1, "", 0, undefined],
      ["1.5", 1.5, "", 1, undefined],
      ["2", 2, "The Duel", 2, 22],
    ],
  );
});

void test("a pasted link or id opens that manga, and a title that starts with ID is searched", async () => {
  const found = async (title: string) => {
    const { requests } = answerWith([
      { data: { manga: detail, mangas: { edges: [] }, related: null } },
    ]);
    const { items } = await AllManga.getSearchResults({ title }, undefined);
    return [sent(requests[0]).variables.id, items[0]?.mangaId];
  };
  const id = "ex9vXC6gWYY9bGkSo";
  assert.deepEqual(await found(`https://mkissa.to/manga/${id}?x=1`), [id, id]);
  assert.deepEqual(await found(`https://allmanga.to/manga/${id}/chapter-1-sub`), [id, id]);
  assert.deepEqual(await found(`id: ${id}`), [id, id]);
  assert.deepEqual(await found("ID: Invaded"), [undefined, undefined]);
});

void test("the forms use only ids the device accepts", () => {
  answerWith([]);
  assert.deepEqual(unsafeIds(new SettingsForm().getSections()), []);
  assert.deepEqual(unsafeIds(new SearchForm(undefined).getSections()), []);
});

void test("details show the score, views, rank and release, and leave out what is missing", () => {
  const info = details({
    score: 7.72,
    averageScore: 77,
    type: "Manhwa",
    countryOfOrigin: "KR",
    magazine: "KakaoPage",
    airedStart: { year: 2020 },
    banner: "https://banners.example/1.jpg",
    thumbnails: ["mcovers/a/001.webp", "https://covers.example/2.jpg"],
    pageStatus: { views: "954814" },
    siteRanks: {
      entries: [
        { key: "weekly", position: 1 },
        { key: "overall", position: 4 },
      ],
    },
  });
  assert.equal(info.rating, 0.772);
  assert.equal(info.bannerUrl, "https://banners.example/1.jpg");
  assert.deepEqual(info.artworkUrls, [
    "https://wp.youtube-anime.com/aln.youtube-anime.com/mcovers/a/001.webp",
    "https://covers.example/2.jpg",
  ]);
  assert.deepEqual(info.additionalInfo, {
    Views: "954.8K",
    Rank: "#4",
    Type: "Manhwa",
    Year: "2020",
    Country: "Korea",
    Magazine: "KakaoPage",
  });

  assert.equal(details({ score: null, averageScore: 68 }).rating, 0.68);
  const empty = details({ type: null, score: null, pageStatus: null, siteRanks: null });
  assert.equal("rating" in empty, false);
  assert.equal("bannerUrl" in empty, false);
  assert.deepEqual(empty.additionalInfo, {});
});

const related = (state: object) => {
  answerWith([], undefined, state);
  const sub = 3;
  const cards = [
    { _id: "a", name: "A", availableChapters: { sub } },
    { _id: "empty", name: "Empty", availableChapters: { sub: 0 } },
    { _id: "adult", name: "Adult", availableChapters: { sub }, isAdult: true },
    null,
  ];
  return parseRelated(JSON.stringify({ data: { related: cards } })).related.map(({ id }) => id);
};

void test("related titles have chapters, and adult ones follow the setting", () => {
  assert.deepEqual(related({}), ["a"]);
  assert.deepEqual(related({ "allmanga-show-adult": true }), ["a", "adult"]);
  assert.deepEqual(parseRelated('{"data":{"related":null}}'), {
    related: [],
    byAuthor: [],
    similar: [],
  });
});

void test("a title page lists related titles, others by the author and similar ones", async () => {
  const relatedMangas = [
    { mangaId: "novel", relation: "side story" },
    { mangaId: "novel", relation: "adapted from" },
    { mangaId: "fan", relation: "doujinshi" },
  ];
  const card = (id: string) => ({ _id: id, name: id, availableChapters: { sub: 1 } });
  const { requests } = answerWith([
    { data: { manga: { ...detail, genres: ["Action", "Harem"], relatedMangas } } },
    {
      data: {
        related: [card("novel")],
        byAuthor: { edges: [card("self"), card("novel"), card("other")] },
        similar: { edges: [card("self"), card("alike")] },
      },
    },
  ]);
  const { mangaInfo } = await AllManga.getMangaDetails("self");
  assert.deepEqual(sent(requests[1]).variables, {
    ids: ["novel"],
    authors: detail.authors,
    hasAuthors: true,
    genres: ["Action", "Harem"],
    hasGenres: true,
    allowAdult: false,
  });
  assert.deepEqual(
    mangaInfo.extras?.map(({ title, items }) => [title, items.map(({ id }) => id)]),
    [
      ["Related Titles", ["novel"]],
      ["More by the Author", ["other"]],
      ["You May Also Like", ["alike"]],
    ],
  );
  const [item] = mangaInfo.extras?.[0]?.items ?? [];
  assert.equal(item && "subtitle" in item ? item.subtitle : undefined, "Side Story");

  // An empty list of authors or genres would match every title.
  const unnamed = answerWith([
    { data: { manga: { ...detail, authors: null, genres: [], relatedMangas } } },
    { data: { related: null } },
  ]);
  assert.deepEqual((await AllManga.getMangaDetails("self")).mangaInfo.extras, []);
  assert.equal(sent(unnamed.requests[1]).variables.hasAuthors, false);
  assert.equal(sent(unnamed.requests[1]).variables.hasGenres, false);

  const alone = answerWith([{ data: { manga: { ...detail, authors: null, genres: null } } }]);
  const { mangaInfo: plain } = await AllManga.getMangaDetails("self");
  assert.equal(plain.shareUrl, "https://mkissa.to/manga/self");
  assert.equal(alone.requests.length, 1);
});

void test("a card shows its chapter total and rating, and nothing it does not have", () => {
  const subtitle = (extra: object) =>
    parseMangaList(
      JSON.stringify({ data: { mangas: { edges: [{ _id: "a", name: "A", ...extra }] } } }),
    )[0]?.subtitle;
  assert.equal(subtitle({ availableChapters: { sub: 219 }, score: 8.63 }), "219 Chs • ★ 8.6");
  assert.equal(subtitle({ availableChapters: { sub: 5 }, score: null }), "5 Chs");
  assert.equal(subtitle({ availableChapters: { sub: 1 } }), "1 Ch");
  assert.equal(subtitle({ availableChapters: { sub: 0 }, score: 7 }), "★ 7.0");
  assert.equal(subtitle({}), undefined);
});

const chipsOf = async (id: string, answers: unknown[]) => {
  const section = (await AllManga.getDiscoverSections()).find((candidate) => candidate.id === id);
  assert.ok(section);
  const { requests } = answerWith(answers);
  const { items } = await AllManga.getDiscoverSectionItems(section, undefined);
  const chips = items.flatMap((item) =>
    item.type === "genresCarouselItem" ? [[item.name, item.searchQuery.metadata] as const] : [],
  );
  return { chips, requests };
};
const opened = async (metadata: unknown, title = "", sort = "Top") => {
  const recommendations = [{ anyCard: { _id: "a", name: "A" } }];
  const { requests } = answerWith([
    { data: { queryPopular: { recommendations }, mangas: { edges: [{ _id: "a", name: "A" }] } } },
  ]);
  const { items } = await AllManga.getSearchResults(
    { title, metadata: metadata as object },
    { page: 2 },
    { id: sort, label: "" },
  );
  assert.deepEqual([items.map(({ mangaId }) => mangaId), requests.length], [["a"], 1]);
  return sent(requests[0]);
};

void test("the popular chips cost no request until one is tapped", async () => {
  const { chips, requests } = await chipsOf("popular_ranges", []);
  assert.equal(requests.length, 0);
  assert.deepEqual(
    chips.map(([name]) => name),
    ["Daily", "Weekly", "Monthly"],
  );
  const ranges = [];
  for (const [, metadata] of chips) {
    const { variables } = await opened(metadata);
    assert.equal(variables.page, 2);
    ranges.push(variables.dateRange);
  }
  assert.deepEqual(ranges, [1, 7, 30]);
  assert.match((await opened(chips[0]?.[1], "one piece")).query, /mangas\(search/);
});

void test("the site's tags open the site's own lists, and its broken ones are searched", async () => {
  const edges = [
    { name: "Past Encounter", slug: "theme:past_encounter", tagType: null },
    { name: "Comic Growl", slug: "comic_growl-magazine", tagType: "magazine" },
    { name: "Chef/s", slug: "theme:chef_s", tagType: null },
    { name: "Plain-Looking Lead", slug: "theme:plain_looking_lead", tagType: null },
  ];
  const { chips, requests } = await chipsOf("tags", [{ data: { queryTags: { edges } } }]);
  // Without the slug the API answers with no tags.
  assert.match(sent(requests[0]).query, /\bslug\b/);
  assert.deepEqual(chips, [
    [
      "Past Encounter",
      { genres: { "Past%20Encounter": "included" }, tagSlug: "theme:past_encounter" },
    ],
    ["Comic Growl", { magazine: "Comic Growl", tagSlug: "comic_growl-magazine" }],
    ["Chef/s", { genres: { "Chef%2Fs": "included" } }],
    ["Plain-Looking Lead", { genres: { "Plain-Looking%20Lead": "included" } }],
  ]);

  const [tag, magazine, broken] = chips.map(([, metadata]) => metadata);
  const list = await opened(tag);
  assert.match(list.query, /queryListForTag/);
  assert.deepEqual(list.variables.search, {
    slug: "theme:past_encounter",
    format: "manga",
    limit: 20,
    page: 2,
    allowAdult: false,
    allowUnknown: false,
  });
  const searched = async (metadata: unknown, title?: string, sort?: string) =>
    (await opened(metadata, title, sort)).variables.search as Record<string, unknown>;
  assert.deepEqual((await searched(broken)).tags, ["Chef/s"]);
  assert.deepEqual((await searched(tag, "love")).tags, ["Past Encounter"]);
  assert.equal((await searched(magazine, "", "Popular")).magazine, "Comic Growl");

  // Filters keep the tag, and leave the site's list, which cannot take any.
  const filtered = new SearchForm(magazine as object).getSearchQueryMetadata();
  assert.equal((await searched(filtered)).magazine, "Comic Growl");
});

void test("Discover's rows keep their order and ask for what they are named after", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 30, 12) });
  const sections = await AllManga.getDiscoverSections();
  assert.deepEqual(
    sections.map(({ title }) => title),
    [
      "Popular All Time",
      "Popular",
      "Manga 2026",
      "Trending",
      "Recommended",
      "Latest Updates",
      "Most Saved",
      "Fall 2026 Anime",
      "Browse Tags",
      "Most Boosted",
      "Genres",
    ],
  );
  const asked = async (id: string) => {
    const section = sections.find((candidate) => candidate.id === id);
    assert.ok(section);
    const { requests } = answerWith([
      { data: { queryPopular: { recommendations: [] }, mangas: { edges: [] } } },
    ]);
    await AllManga.getDiscoverSectionItems(section, { page: 2 });
    const { variables } = sent(requests[0]);
    assert.equal((variables.pageSearch as { page: number } | undefined)?.page ?? variables.page, 2);
    return variables;
  };
  const search = async (id: string) => (await asked(id)).search as Record<string, unknown>;
  assert.equal((await asked("popular")).dateRange, 0);
  assert.equal((await search("year")).year, 2026);
  assert.equal((await search("most_saved")).siteRankSlot, "bookmarked");
  assert.equal((await search("most_boosted")).siteRankSlot, "boostedMonthly");
  const adaptations = await asked("adaptations");
  assert.deepEqual([adaptations.season, adaptations.year], ["Fall", 2026]);

  t.mock.timers.setTime(new Date(2027, 0, 1).getTime());
  assert.ok(
    (await AllManga.getDiscoverSections()).some(({ title }) => title === "Winter 2027 Anime"),
  );
});

void test("each search filter reaches the site, and titles without chapters never show", async (t) => {
  // The clocks change on March 14, so that day has 23 hours.
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2027, 2, 15, 12) });
  const search = async (metadata: object, sort?: string) => {
    const { requests } = answerWith([{ data: { mangas: { edges: [] } } }]);
    const option = sort === undefined ? undefined : { id: sort, label: "" };
    await AllManga.getSearchResults({ title: "", metadata }, undefined, option);
    return sent(requests[0]).variables.search as Record<string, unknown>;
  };
  const plain = await search({});
  assert.deepEqual([plain.sortBy, plain.epRangeStart, plain.epRangeEnd], ["Top", 1, undefined]);
  assert.equal((await search({}, "Popular")).sortBy, "Popular");

  const range = await search({ chapterCount: ["11-50"] });
  assert.deepEqual([range.epRangeStart, range.epRangeEnd], [11, 50]);
  const open = await search({ chapterCount: ["2001"] });
  assert.deepEqual([open.epRangeStart, open.epRangeEnd], [2001, undefined]);

  const release = await search({ season: ["Fall"], year: "2025", author: "Oda Eiichiro" });
  assert.deepEqual(
    [release.season, release.year, release.authors],
    ["Fall", 2025, ["Oda Eiichiro"]],
  );
  const cleared = await search({
    updateDay: [],
    chapterCount: [],
    season: [],
    year: "",
    author: "",
  });
  assert.deepEqual(cleared, plain);

  const yesterday = await search({ updateDay: ["1"] });
  assert.equal(yesterday.dateRangeStart, new Date(2027, 2, 14).getTime() / 1000);
  assert.equal(yesterday.dateRangeEnd, new Date(2027, 2, 15).getTime() / 1000 - 1);
  assert.equal(Number(yesterday.dateRangeEnd) - Number(yesterday.dateRangeStart), 23 * 3600 - 1);
});
