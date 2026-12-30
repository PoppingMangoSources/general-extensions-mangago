#!/usr/bin/env node
// Runs a source against its live site and saves what a reader would see: every Discover section, a
// title, its chapters and the first and last pages, with each image fetched through the source's
// own interceptors. Writes bundles/preview/<Name>/index.html, and sheet.png when Chrome is found.
//
//   node scripts/preview-source.mjs <Name> [--title <mangaId>] [--flaresolverr <uri>]
//
// A failed step or image exits 1. A Cloudflare challenge is BLOCKED (exit 2), never a pass.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { runSourceTests } from "../node_modules/@paperback/toolchain/dist/src/toolchain/test/test.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CARDS = 6;
const CHROMES = [
  "/opt/pw-browsers/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

const escape = (value) =>
  String(value ?? "").replace(/[&<>"]/g, (char) => `&#${char.codePointAt(0)};`);

/** The extension of an image from its first bytes, or undefined when it is not one. */
export function imageType(bytes) {
  const ascii = Buffer.from(bytes.subarray(0, 16)).toString("latin1");
  if (ascii.startsWith("\x89PNG")) return "png";
  if (ascii.startsWith("\xff\xd8\xff")) return "jpg";
  if (ascii.startsWith("GIF8")) return "gif";
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "webp";
  if (/^ftyp(avif|avis|mif1)/.test(ascii.slice(4))) return "avif";
  return undefined;
}

const isChallenge = (error) =>
  // The source's own copy of the class comes from another realm, so compare by name.
  error?.type === "cloudflareError" || /cloudflare/i.test(String(error));

/** Solves a challenge through FlareSolverr and hands the source its cookies, as the toolchain does. */
async function solveChallenge(uri, source, application, request) {
  const response = await fetch(uri, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: "request.get", url: request.url }),
  });
  const { status, message, solution } = await response.json();
  if (status !== "ok") throw new Error(`Cloudflare bypass failed: ${message}`);
  application.getDefaultUserAgent = async () => solution.userAgent;
  const cookies = solution.cookies.map(({ name, value, domain, path: cookiePath }) => ({
    name,
    value,
    domain,
    path: cookiePath,
  }));
  await source.cloudflareBypassCompleted(request, cookies, {});
}

/** Drives the extension as the app does and returns the sheet's rows and its problems. */
export async function preview(source, application, { directory, titleId, flaresolverr }) {
  const rows = [];
  const problems = [];
  let blocked = false;
  let images = 0;
  let solving;

  const attempt = async (name, action) => {
    try {
      try {
        return await action();
      } catch (error) {
        const request = isChallenge(error) && error.resolutionRequest;
        if (!flaresolverr || !request || !source.cloudflareBypassCompleted) throw error;
        await (solving ??= solveChallenge(flaresolverr, source, application, request));
        return await action();
      }
    } catch (error) {
      blocked ||= isChallenge(error);
      problems.push(`${name}: ${error?.message ?? error}`);
      return undefined;
    }
  };
  const image = async (name, url) => {
    const file = await attempt(name, async () => {
      if (!url) throw new Error("no image URL");
      const [response, body] = await application.scheduleRequest({ url, method: "GET" });
      const bytes = new Uint8Array(body);
      const type = imageType(bytes);
      if (response.status !== 200 || !type)
        throw new Error(`HTTP ${response.status}, ${type ?? "not an image"}: ${url}`);
      images += 1;
      const saved = `${String(images).padStart(3, "0")}.${type}`;
      fs.writeFileSync(path.join(directory, saved), bytes);
      return saved;
    });
    return file ? `<img src="${file}">` : `<div class="missing">${escape(name)}</div>`;
  };
  const card = async (item) => {
    const lines = [
      item.supertitle,
      item.subtitle,
      item.infoItems?.map((info) => info.text).join(" | "),
    ];
    const cover = await image(item.title, item.imageUrl);
    return `<figure>${cover}<b>${escape(item.title)}</b>${lines
      .filter(Boolean)
      .map((line) => `<span>${escape(line)}</span>`)
      .join("")}</figure>`;
  };
  const row = async (heading, items) => {
    const cards = items.filter((item) => item.mangaId).slice(0, CARDS);
    const names = items.filter((item) => !item.mangaId).map((item) => item.name ?? item.title);
    const body = names.length ? `<p>${names.map(escape).join(" | ")}</p>` : "";
    rows.push(`<h2>${escape(heading)}</h2>${body}<div>
${(await Promise.all(cards.map(card))).join("\n")}</div>`);
  };

  await attempt("initialise", () => source.initialise());
  let mangaId = titleId;
  const sections = source.getDiscoverSections
    ? await attempt("getDiscoverSections", () => source.getDiscoverSections())
    : [];
  for (const section of sections ?? []) {
    const result = await attempt(section.title, () =>
      source.getDiscoverSectionItems(section, undefined),
    );
    if (!result) continue;
    if (!result.items.length) problems.push(`${section.title}: no items`);
    mangaId ??= result.items.find((item) => item.mangaId)?.mangaId;
    await row(`${section.title} (${result.items.length})`, result.items);
  }
  if (!mangaId && !blocked) {
    const found = await attempt("getSearchResults", () =>
      source.getSearchResults({ title: "" }, undefined, undefined),
    );
    mangaId = found?.items[0]?.mangaId;
    if (found) await row(`Search (${found.items.length})`, found.items);
  }

  const manga =
    mangaId && (await attempt("getMangaDetails", () => source.getMangaDetails(mangaId)));
  if (manga) {
    const info = manga.mangaInfo;
    const facts = {
      ID: mangaId,
      Author: info.author,
      Artist: info.artist,
      Status: info.status,
      Rating: info.rating,
      Tags: info.tagGroups?.flatMap((group) => group.tags.map((tag) => tag.title)).join(", "),
      Synopsis: info.synopsis,
    };
    const list = Object.entries(facts)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([key, value]) => `<p><b>${key}</b> ${escape(value)}</p>`);
    rows.push(`<h2>${escape(info.primaryTitle)}</h2><div>
<figure>${await image("title cover", info.thumbnailUrl)}</figure><article>${list.join("")}</article></div>`);
  }
  const chapters = manga && (await attempt("getChapters", () => source.getChapters(manga)));
  if (chapters && !chapters.length) problems.push("getChapters: no chapters");
  const chapter = chapters?.[0];
  const details =
    chapter && (await attempt("getChapterDetails", () => source.getChapterDetails(chapter)));
  if (details) {
    const heading = `${chapters.length} chapters, reading Ch. ${chapter.chapNum} ${chapter.title ?? ""}`;
    if (details.html) {
      const text = details.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      rows.push(`<h2>${escape(heading)}</h2><p>${text.slice(0, 900)}</p>`);
    } else {
      const pages = details.pages ?? [];
      if (!pages.length) problems.push("getChapterDetails: no pages");
      const shown = [...new Set([0, 1, 2, pages.length - 1])].filter((index) => pages[index]);
      const read = await Promise.all(
        shown.map(
          async (index) =>
            `<figure>${await image(`page ${index + 1}`, pages[index])}<b>${index + 1} of ${pages.length}</b></figure>`,
        ),
      );
      rows.push(`<h2>${escape(heading)}</h2><div>${read.join("")}</div>`);
    }
  }
  return { rows, problems, blocked, images };
}

/** Bundles one source and calls `drive` with it inside the toolchain's stand-in for the app. */
export async function runSource(name, src, directory, drive) {
  const { build } = await import("rolldown");
  // The toolchain runs a test bundle by calling its runTests, so this one hands the source back.
  const entry = path.join(directory, "entry.ts");
  const main = path.relative(directory, path.join(src, name, "main"));
  fs.writeFileSync(
    entry,
    `import { ${name} } from "${main.startsWith(".") ? main : `./${main}`}";
export const runTests = (logger) => logger.drive(${name}, Application);\n`,
  );
  const bundle = path.join(directory, "source.js");
  await build({
    input: entry,
    cwd: ROOT,
    logLevel: "warn",
    transform: { target: "es2020" },
    output: { file: bundle, format: "iife", name: "source" },
  });
  await runSourceTests({ console: () => console, drive }, bundle);
  fs.rmSync(entry);
  fs.rmSync(bundle);
}

async function main(argv) {
  const option = (flag) => {
    const at = argv.indexOf(flag);
    return at === -1 ? undefined : argv.splice(at, 2)[1];
  };
  const titleId = option("--title");
  const flaresolverr = option("--flaresolverr");
  const [name] = argv;
  if (!name || !fs.existsSync(path.join(ROOT, "src", name, "main.ts"))) {
    console.error(
      "Usage: node scripts/preview-source.mjs <Name> [--title <mangaId>] [--flaresolverr <uri>]",
    );
    return 2;
  }
  const directory = path.join(ROOT, "bundles", "preview", name);
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  let result;
  await runSource(name, path.join(ROOT, "src"), directory, async (source, application) => {
    result = await preview(source, application, { directory, titleId, flaresolverr });
  });

  const { rows, problems, blocked, images } = result;
  const page = path.join(directory, "index.html");
  fs.writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><title>${name}</title><style>
body{font:14px sans-serif;background:#1c1c1e;color:#eee;margin:16px}
div{display:flex;gap:12px}figure{margin:0;width:170px;flex:none}
img,.missing{width:170px;height:240px;object-fit:contain;background:#333;display:block}
.missing{color:#ff6961}b,span{display:block;overflow:hidden;max-height:36px}span{color:#aaa}
article{max-width:850px;max-height:300px;overflow:hidden}article b{display:inline}</style>
<h1>${name}</h1>${rows.join("\n")}
${problems.map((problem) => `<p class="missing" style="height:auto;width:auto">${escape(problem)}</p>`).join("")}`,
  );
  const chrome = CHROMES.find((file) => fs.existsSync(file));
  const sheet = path.join(directory, "sheet.png");
  if (chrome && rows.length) {
    const height = 140 + rows.length * 345 + problems.length * 40;
    execFileSync(
      chrome,
      [
        "--headless",
        "--no-sandbox",
        "--hide-scrollbars",
        "--allow-file-access-from-files",
        `--window-size=1130,${height}`,
        `--screenshot=${sheet}`,
        `file://${page}`,
      ],
      { stdio: "ignore", timeout: 60_000 },
    );
  }
  for (const problem of problems) console.log(`${blocked ? "BLOCKED" : "FAIL"} ${problem}`);
  console.log(`${rows.length} row(s), ${images} image(s), ${problems.length} problem(s).`);
  console.log(fs.existsSync(sheet) ? sheet : page);
  if (blocked) return 2;
  return problems.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exitCode = await main(process.argv.slice(2));
