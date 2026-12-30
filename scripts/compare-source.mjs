#!/usr/bin/env node
// Shows what a change does to the reader. Runs the source as it was at a commit and as it is now
// on the same responses, and prints every difference in the Discover sections, cards, details,
// chapters, chapter text, forms and sorting options. A rewrite should print nothing it cannot
// explain.
//
//   node scripts/compare-source.mjs <Name> [ref, origin/0.9/test by default]
//
// Responses come from test/responses/<Name>.json (URL path to body) when it has the path, and
// from the live site otherwise. Exits 2 as BLOCKED when neither version got a response.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { runSource } from "./preview-source.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

/** Everything the app would show, read the way the app reads it. */
export async function observe(source) {
  const seen = {};
  const read = async (name, action) => {
    try {
      seen[name] = await action();
    } catch (error) {
      seen[name] = `Error: ${error?.message ?? error}`;
    }
    return typeof seen[name] === "string" ? undefined : seen[name];
  };
  await source.initialise();
  let mangaId;
  const sections = source.getDiscoverSections
    ? await read("Discover", () => source.getDiscoverSections())
    : [];
  for (const section of sections ?? []) {
    const result = await read(`Discover > ${section.title}`, () =>
      source.getDiscoverSectionItems(section, undefined),
    );
    mangaId ??= result?.items.find((item) => item.mangaId)?.mangaId;
  }
  await read("Sorting", () => source.getSortingOptions?.({ title: "" }) ?? []);
  const found = await read("Search", () => source.getSearchResults({ title: "a" }, undefined));
  mangaId ??= found?.items[0]?.mangaId;
  await read("Settings", async () => (await source.getSettingsForm?.())?.getSections());
  await read("Advanced search", async () =>
    (await source.getAdvancedSearchForm?.({ title: "" }))?.getSections(),
  );
  const manga = mangaId && (await read("Details", () => source.getMangaDetails(mangaId)));
  if (!manga) return seen;
  const chapters = await read("Chapters", async () =>
    (await source.getChapters(manga)).map((chapter) => ({ ...chapter, sourceManga: undefined })),
  );
  for (const chapter of new Set([chapters?.[0], chapters?.at(-1)])) {
    if (!chapter) continue;
    await read(`Reader > ${chapter.chapterId}`, () =>
      source.getChapterDetails({ ...chapter, sourceManga: manga }),
    );
  }
  return seen;
}

/** Answers requests from saved bodies, then from `cache`, then from the site. */
export function replay(application, saved, cache) {
  const send = application.scheduleRequest;
  application.scheduleRequest = async (request) => {
    const body = saved[new URL(request.url).pathname];
    if (body !== undefined) {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      const response = { url: request.url, status: 200, headers: {}, cookies: [] };
      return [response, new TextEncoder().encode(text).buffer];
    }
    const key = JSON.stringify([request.method, request.url, request.body]);
    if (!cache.has(key)) cache.set(key, send(request));
    return cache.get(key);
  };
}

/** Drops generated handler names and sorts keys, so only what the reader gets can differ. */
export function readerValue(key, value) {
  if (/^on[A-Z]/.test(key)) return undefined;
  if (!value || Object.getPrototypeOf(value) === null || Array.isArray(value)) return value;
  if (typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}

async function main([name, ref = "origin/0.9/test"]) {
  if (!name || !fs.existsSync(path.join(ROOT, "src", name, "main.ts"))) {
    console.error("Usage: node scripts/compare-source.mjs <Name> [ref]");
    return 1;
  }
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, maxBuffer: 1 << 28 });
  if (!git("ls-tree", ref, `src/${name}/main.ts`).length) {
    console.log(`${name} is new since ${ref}: nothing to compare.`);
    return 0;
  }
  const directory = path.join(ROOT, "bundles", "compare", name);
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  // All of src, because a source may import the shared helpers.
  execFileSync("tar", ["-x", "-C", directory], { input: git("archive", ref, "src") });

  const file = path.join(ROOT, "test", "responses", `${name}.json`);
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const cache = new Map();
  let blocked = true;
  for (const [version, root] of [
    ["before", directory],
    ["after", ROOT],
  ]) {
    await runSource(name, path.join(root, "src"), directory, async (source, application) => {
      replay(application, saved, cache);
      const seen = await observe(source);
      blocked &&= Object.values(seen).some((value) => /^Error: .*cloudflare/i.test(value));
      const text = JSON.stringify(seen, readerValue, 2);
      fs.writeFileSync(path.join(directory, `${version}.json`), `${text}\n`);
    });
  }
  fs.rmSync(path.join(directory, "src"), { recursive: true });
  const { stdout } = spawnSync(
    "git",
    ["diff", "--no-index", "--no-color", "--unified=2", "before.json", "after.json"],
    { cwd: directory, encoding: "utf8", maxBuffer: 1 << 28 },
  );
  const lines = stdout.split("\n").slice(4);
  console.log(lines.slice(0, 300).join("\n"));
  if (lines.length > 300) console.log(`... ${lines.length - 300} more lines`);
  if (blocked) {
    console.log(`BLOCKED by Cloudflare: save its responses in test/responses/${name}.json.`);
    return 2;
  }
  console.log(
    stdout
      ? `Readers see the changes above since ${ref}. Explain each one or restore it.`
      : `Readers see no change since ${ref}.`,
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exitCode = await main(process.argv.slice(2));
