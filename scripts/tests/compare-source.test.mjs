import assert from "node:assert/strict";
import test from "node:test";

import { observe, readerValue, replay } from "../compare-source.mjs";

const source = {
  initialise: async () => {},
  getDiscoverSections: async () => [{ id: "a", title: "Popular" }],
  getDiscoverSectionItems: async () => ({ items: [{ mangaId: "1", title: "One" }] }),
  getSearchResults: async () => ({ items: [] }),
  getMangaDetails: async (mangaId) => ({ mangaId, mangaInfo: { status: "Ongoing" } }),
  getChapters: async (sourceManga) => [{ chapterId: "5", title: "End", sourceManga }],
  getChapterDetails: async ({ chapterId }) => ({ id: chapterId, html: "<h2>End</h2>" }),
};
const text = async (changes = {}) =>
  JSON.stringify(await observe({ ...source, ...changes }), readerValue);

void test("a dropped capital, row, heading or method shows up as a difference", async () => {
  const before = await text();
  assert.equal(await text(), before);
  const losses = {
    getMangaDetails: async (mangaId) => ({ mangaId, mangaInfo: { status: "ongoing" } }),
    getDiscoverSections: async () => [],
    getChapterDetails: async ({ chapterId }) => ({ id: chapterId, html: "" }),
    getChapters: async () => {
      throw new Error("broken");
    },
  };
  for (const [name, method] of Object.entries(losses))
    assert.notEqual(await text({ [name]: method }), before, name);
});

void test("key order and generated handler names are not differences", () => {
  assert.equal(
    JSON.stringify({ b: 1, a: { d: 1, c: 2 }, onValueChange: "x1" }, readerValue),
    JSON.stringify({ a: { c: 2, d: 1 }, b: 1 }),
  );
});

void test("both versions get the saved body, and any other request is sent once", async () => {
  let sent = 0;
  const cache = new Map();
  const read = async (url) => {
    const application = { scheduleRequest: async () => [{ status: 200 }, (sent += 1)] };
    replay(application, { "/api/a": { ok: true } }, cache);
    return application.scheduleRequest({ url, method: "GET" });
  };
  const [response, body] = await read("https://a.b/api/a?page=1");
  assert.equal(response.status, 200);
  assert.equal(new TextDecoder().decode(body), '{"ok":true}');
  await read("https://a.b/api/b");
  await read("https://a.b/api/b");
  assert.equal(sent, 1);
});
