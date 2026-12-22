/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

import type { Request } from "@paperback/types";

import { fetchChapterPages } from "../../src/AllManga/network";
import { parsePageUrls } from "../../src/AllManga/parsers";

const page = "images133/gyybhSytWofr4wyGp/353/sub_1797603359/1.webp";
const own = {
  sourceName: "YoutubeAnime",
  pictureUrlHead: null,
  pictureUrls: [{ num: 1, url: page }],
};
const failure = (message: string) => ({ errors: [{ message }], data: { chaptersForRead: null } });

// Answers each request in turn, repeating the last answer, and records requests and waits.
const answerWith = (...answers: unknown[]) => {
  const requests: Request[] = [];
  const sleeps: number[] = [];
  Object.assign(globalThis, {
    Application: {
      scheduleRequest: async (request: Request) => {
        requests.push(request);
        return [{ status: 200 }, JSON.stringify(answers[requests.length - 1] ?? answers.at(-1))];
      },
      arrayBufferToUTF8String: (body: string) => body,
      sleep: async (seconds: number) => {
        sleeps.push(seconds);
      },
    },
  });
  return { requests, sleeps };
};

void test("a chapter's pages come from one API request, not the reader page", async () => {
  const { requests, sleeps } = answerWith({ data: { chaptersForRead: { edges: [own] } } });
  assert.deepEqual(await fetchChapterPages("gyybhSytWofr4wyGp", "353"), [own]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "https://api.mkissa.net/api");
  const body = JSON.parse(requests[0]?.body as string) as { query: string; variables: unknown };
  assert.match(body.query, /chaptersForRead/);
  assert.deepEqual(body.variables, {
    mangaId: "gyybhSytWofr4wyGp",
    translationType: "sub",
    chapterString: "353",
    limit: 10,
  });
  assert.deepEqual(sleeps, []);
});

void test("a limited read waits as long as the API asks, then retries", async () => {
  const { requests, sleeps } = answerWith(
    failure("Too many requests, please try again in 2 seconds."),
    failure("NEED_CAPTCHA"),
    { data: { chaptersForRead: { edges: [own] } } },
  );
  assert.deepEqual(await fetchChapterPages("a", "1"), [own]);
  assert.equal(requests.length, 3);
  assert.deepEqual(sleeps, [2, 5]);
});

void test("a limit that never lifts ends in a readable error", async () => {
  const { requests, sleeps } = answerWith(failure("NEED_CAPTCHA"));
  await assert.rejects(fetchChapterPages("a", "1"), /limiting how fast chapters load/);
  assert.equal(requests.length, 6);
  assert.equal(sleeps.length, 5);
});

void test("any other API error is reported at once", async () => {
  const { requests } = answerWith(failure("Cannot query field"));
  await assert.rejects(fetchChapterPages("a", "1"), /Cannot query field/);
  assert.equal(requests.length, 1);
});

void test("the site's own server is chosen over mirrors, which are often dead", () => {
  const dead = { sourceName: "AL", pictureUrlHead: "scans-hot.leanbox.us", pictureUrls: ["1.png"] };
  const mirror = { sourceName: "Weebcent", pictureUrls: [{ url: "https://hot.example/1.png" }] };
  assert.deepEqual(parsePageUrls([dead, mirror, own], "original"), [
    `https://ytimgf.youtube-anime.com/${page}`,
  ]);
  assert.deepEqual(parsePageUrls([own], "800"), [
    `https://wp.youtube-anime.com/ytimgf.youtube-anime.com/${page}?w=800`,
  ]);
  assert.deepEqual(parsePageUrls([mirror], "original"), ["https://hot.example/1.png"]);
  assert.deepEqual(parsePageUrls([], "original"), []);
});
