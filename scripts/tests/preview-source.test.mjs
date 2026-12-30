import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { imageType, preview } from "../preview-source.mjs";

const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const item = { mangaId: "1", title: "One & Two", imageUrl: "https://a.b/good.jpg" };
const source = {
  initialise: async () => {},
  getDiscoverSections: async () => [{ id: "a", title: "Popular" }],
  getDiscoverSectionItems: async () => ({ items: [item] }),
  getMangaDetails: async (mangaId) => ({
    mangaId,
    mangaInfo: { primaryTitle: "One", thumbnailUrl: item.imageUrl, status: "Ongoing" },
  }),
  getChapters: async () => [{ chapterId: "1", chapNum: 1 }],
  getChapterDetails: async () => ({ pages: ["https://a.b/good.jpg", "https://a.b/bad.jpg"] }),
};
const application = {
  scheduleRequest: async ({ url }) =>
    url.includes("bad") ? [{ status: 403 }, new Uint8Array(8)] : [{ status: 200 }, JPG],
};
const run = (changes = {}, options = {}) =>
  preview({ ...source, ...changes }, application, {
    directory: fs.mkdtempSync(path.join(os.tmpdir(), "preview-")),
    ...options,
  });

void test("images are known by their bytes, not their name", () => {
  assert.equal(imageType(JPG), "jpg");
  assert.equal(imageType(Buffer.from("<html>Not found</html>")), undefined);
});

void test("covers and pages are fetched, and a page the host refuses is a problem", async () => {
  const { rows, problems, blocked, images } = await run();
  assert.equal(rows.length, 3);
  assert.equal(images, 3);
  assert.equal(blocked, false);
  assert.deepEqual(problems, ["page 2: HTTP 403, not an image: https://a.b/bad.jpg"]);
  assert.match(rows[0], /One &#38; Two/);
});

void test("an empty section is a problem and a Cloudflare challenge is blocked", async () => {
  const empty = await run({ getDiscoverSectionItems: async () => ({ items: [] }) });
  assert.ok(empty.problems.includes("Popular: no items"));
  const challenge = async () => {
    throw new Error("Cloudflare bypass is required");
  };
  assert.equal((await run({ getDiscoverSectionItems: challenge })).blocked, true);
});

void test("a challenge is solved once through FlareSolverr and the step runs again", async () => {
  let solves = 0;
  const server = http.createServer((_, response) => {
    solves += 1;
    const solution = { userAgent: "Solved", cookies: [{ name: "cf", value: "1", domain: "a.b" }] };
    response.end(JSON.stringify({ status: "ok", solution }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const flaresolverr = `http://127.0.0.1:${server.address().port}/v1`;
  let cookies = [];
  const guarded = (action) => async () => {
    if (cookies.length) return action();
    throw Object.assign(new Error("Cloudflare bypass is required"), {
      type: "cloudflareError",
      resolutionRequest: { url: "https://a.b", method: "GET" },
    });
  };
  const site = {
    getDiscoverSectionItems: guarded(source.getDiscoverSectionItems),
    cloudflareBypassCompleted: async (_, solved) => {
      cookies = solved;
    },
  };
  try {
    const { problems, blocked } = await run(site, { flaresolverr });
    assert.equal(blocked, false);
    assert.equal(solves, 1);
    assert.equal(cookies[0].name, "cf");
    assert.deepEqual(problems, ["page 2: HTTP 403, not an image: https://a.b/bad.jpg"]);
    // Cookies that don't satisfy the site leave the run blocked, never passed.
    cookies = [];
    const refused = await run(
      { ...site, cloudflareBypassCompleted: async () => {} },
      { flaresolverr },
    );
    assert.equal(refused.blocked, true);
  } finally {
    server.close();
  }
});
