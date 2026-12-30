// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CloudflareError } from "@paperback/types";
import * as cheerio from "cheerio";

import { DOMAIN } from "./models";
import { cookieStorageInterceptor, makeRequest } from "./network";

// Opens a chapter on the website, which can pass its own human check, and returns the pages it
// reads in the form of the API's response
export async function loadChapterInWebView(mangaId: string, chapterId: string): Promise<string> {
  // Cloudflare keeps a copy of this page, so it loads even while the website's server is down
  const url = `${DOMAIN}/manga`;
  let html: string | undefined;
  try {
    html = await makeRequest({ url, method: "GET" });
  } catch (error) {
    // The WebView tries to load the page itself, but only the app can solve a challenge
    if (error instanceof CloudflareError) throw error;
  }

  const $ = cheerio.load(html ?? "");
  const script = buildReaderScript(
    `/manga/${mangaId}/chapter-${chapterId}-sub`,
    findParserKey($),
    html === undefined,
  );
  $("head").prepend(`<script>${script}</script>`);

  const { result } = await Application.executeInWebView({
    source: {
      html: $.html(),
      baseUrl: url,
      loadCSS: false,
      loadImages: false,
      userAgent: await Application.getDefaultUserAgent(),
    },
    inject: "return window.__chapterPages",
    storage: { cookies: cookieStorageInterceptor.cookiesForUrl(url) },
  });
  if (typeof result !== "string") {
    throw new Error(
      "AllManga is asking for a human check. Pass it in this extension's settings, then try again.",
    );
  }
  return result;
}

// The page saves the original JSON.parse in a property of the window, whose name is written in its
// script either whole or as parts that are joined
function findParserKey($: cheerio.CheerioAPI): string | undefined {
  const script = $("script:not([src])")
    .toArray()
    .map((element) => $(element).text())
    .find((text) => /defineProperty\(\s*window/.test(text) && /\bJSON\b/.test(text));
  const name = /defineProperty\(\s*window\s*,\s*(["']?[\w$]+["']?)/.exec(script ?? "")?.[1];
  if (!script || !name) return undefined;
  if (/^["']/.test(name)) return name.slice(1, -1);

  const value = new RegExp(`\\b${name.replaceAll("$", "\\$")}\\s*=\\s*([^;]+);`).exec(script)?.[1];
  const parts = value?.match(/["'][\w$]*["']/g) ?? [];
  return parts.map((part) => part.slice(1, -1)).join("") || undefined;
}

function buildReaderScript(
  chapterPath: string,
  parserKey: string | undefined,
  loadPage: boolean,
): string {
  return `(() => {
  let finish;
  window.__chapterPages = new Promise((resolve) => { finish = resolve; });

  // The website decrypts the pages itself, so they are taken as it parses them
  const capture = (parsed) => {
    const pages = parsed?.chapterPages ?? parsed?.data?.chapterPages;
    if (pages) finish(stringify({ data: { chaptersForRead: pages } }));
    return parsed;
  };
  const stringify = JSON.stringify;
  const parse = new Proxy(JSON.parse, {
    apply: (target, thisArg, args) => capture(Reflect.apply(target, thisArg, args)),
  });
  JSON.parse = parse;
  const { json } = Response.prototype;
  Response.prototype.json = function () { return json.call(this).then(capture); };

  // Taking the property first makes the page's own attempt fail, which it ignores
  const parserKey = ${JSON.stringify(parserKey ?? null)};
  if (parserKey) Object.defineProperty(window, parserKey, { value: parse });
  // The page also looks for the original in a new iframe while it loads. Later iframes, such as the
  // human check, have to work.
  for (const name of ["createElement", "createElementNS"]) {
    const create = Document.prototype[name];
    Document.prototype[name] = function (...args) {
      const element = create.apply(this, args);
      if (document.readyState === "loading" && /^iframe$/i.test(element.tagName)) {
        Object.defineProperty(element, "contentWindow", { value: null });
      }
      return element;
    };
  }

  // A chapter only opens from inside the website, which handles clicks once it adds this listener
  const { addEventListener } = EventTarget.prototype;
  EventTarget.prototype.addEventListener = function (type, ...args) {
    if (type === "click" && this === document.documentElement) {
      EventTarget.prototype.addEventListener = addEventListener;
      setTimeout(() => {
        const link = document.createElement("a");
        link.href = ${JSON.stringify(chapterPath)};
        document.body.append(link);
        link.click();
      }, 50);
    }
    return addEventListener.call(this, type, ...args);
  };

  // The website can take 20 seconds to answer. Its human check usually passes by itself, and has
  // its own time limit.
  let waited = 0;
  let checking = 0;
  setInterval(() => {
    if (document.querySelector(".captcha-overlay--visible")) {
      checking++;
    } else {
      waited++;
      checking = 0;
    }
    if (waited >= 45 || checking >= 20) finish();
  }, 1000);
${
  loadPage
    ? `
  // Writing the page into this one keeps everything above in place
  fetch(location.href)
    .then((response) => {
      if (!response.ok) throw new Error(response.status);
      return response.text();
    })
    .then((html) => {
      document.open();
      document.write(html);
      document.close();
    })
    .catch(() => finish());`
    : ""
}
})();`;
}
