// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CloudflareError, type CookieStorageInterceptor } from "@paperback/types";
import * as cheerio from "cheerio";

import { DOMAIN, type ChapterPageEdge } from "../models";

interface Payload {
  chapterPages?: { edges: ChapterPageEdge[] } | null;
}

// Match the parser pin, not its current iframe-realm implementation.
const parsePinnedParserKey = ($: cheerio.CheerioAPI): string | undefined => {
  const script = $("script:not([src])")
    .toArray()
    .map((element) => $(element).text())
    .find((text) => /defineProperty\(\s*window/.test(text) && /\bJSON\b/.test(text));
  if (script == undefined) return undefined;

  const target = /defineProperty\(\s*window\s*,\s*(["']?[A-Za-z0-9_$]+["']?)/.exec(script)?.[1];
  if (target == undefined) return undefined;
  if (/^["']/.test(target)) return target.slice(1, -1);

  // Otherwise the key is a variable, assembled just above the call.
  const assignment = new RegExp(`\\b${target}\\s*=\\s*([^;]+);`).exec(script)?.[1];
  const literals = assignment?.match(/["'][A-Za-z0-9_$]*["']/g);
  if (literals == undefined) return undefined;

  const key = literals.map((literal) => literal.slice(1, -1)).join("");
  return key.length > 0 ? key : undefined;
};

const buildBootstrap = (
  chapterPath: string,
  pinnedKey: string | undefined,
  isPageLoaded: boolean,
): string => {
  // Claiming the key first makes the page's own defineProperty throw, which its try/catch
  // swallows. Both flags have to stay false for that to happen.
  const pin =
    pinnedKey == undefined
      ? ""
      : `
    try {
      Object.defineProperty(window, ${JSON.stringify(pinnedKey)}, {
        value: captureParse,
        writable: false,
        configurable: false,
        enumerable: false,
      });
    } catch (e) {}`;

  // Writing the page into this one keeps everything above in place.
  const load = isPageLoaded
    ? ""
    : `
    fetch(location.href)
      .then(function (response) {
        if (!response.ok) throw new Error(response.status);
        return response.text();
      })
      .then(function (html) {
        document.open();
        document.write(html);
        document.close();
      })
      .catch(function () { finish(""); });`;

  return `
  (function () {
    var doneResolve;
    window.__allMangaResult__ = new Promise(function (r) { doneResolve = r; });
    var settled = false;
    function finish(value) {
      if (settled) return;
      settled = true;
      doneResolve(value);
    }
    function capture(parsed, raw) {
      try {
        if (parsed && (parsed.chapterPages || (parsed.data && parsed.data.chapterPages))) {
          finish(raw);
        }
      } catch (e) {}
    }
    var orig = JSON.parse;
    var captureParse = new Proxy(orig, {
      apply: function (target, thisArg, args) {
        var parsed = Reflect.apply(target, thisArg, args);
        capture(parsed, args[0]);
        return parsed;
      },
    });
    JSON.parse = captureParse;${pin}
    var origJson = Response.prototype.json;
    Response.prototype.json = function () {
      return origJson.call(this).then(function (parsed) {
        capture(parsed, JSON.stringify(parsed));
        return parsed;
      });
    };
    // The page also takes a clean JSON.parse from a new iframe as it boots, and keeps ours without one.
    // Later frames, such as the human check, are left alone.
    ["createElement", "createElementNS"].forEach(function (name) {
      var create = Document.prototype[name];
      Document.prototype[name] = function () {
        var element = create.apply(this, arguments);
        if (document.readyState === "loading" && /^iframe$/i.test(element.tagName)) {
          Object.defineProperty(element, "contentWindow", { value: null });
        }
        return element;
      };
    });
    // The chapter only opens from inside the site, whose router handles clicks from this point on.
    var listen = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type) {
      if (type === "click" && this === document.documentElement) {
        EventTarget.prototype.addEventListener = listen;
        setTimeout(function () {
          var link = document.createElement("a");
          link.href = ${JSON.stringify(chapterPath)};
          document.body.append(link);
          link.click();
        }, 50);
      }
      return listen.apply(this, arguments);
    };
    // The site can take 20 seconds to answer. Its human check usually passes by itself, and its time
    // does not count.
    var waited = 0;
    var checked = 0;
    setInterval(function () {
      if (document.querySelector(".captcha-overlay--visible")) checked++;
      else {
        waited++;
        checked = 0;
      }
      if (waited >= 45 || checked >= 20) finish("");
    }, 1000);${load}
  })();
`;
};

export async function pageListViaWebView(
  mangaId: string,
  chapterNum: string,
  cookieInterceptor: CookieStorageInterceptor,
): Promise<ChapterPageEdge[]> {
  // Cloudflare keeps a copy of this page, so it loads while the site's server does not answer.
  const entryUrl = `${DOMAIN}/manga`;
  const cookies = cookieInterceptor.cookiesForUrl(`${DOMAIN}/`);
  const userAgent = await Application.getDefaultUserAgent();

  let html: string | undefined;
  try {
    const [response, buffer] = await Application.scheduleRequest({ url: entryUrl, method: "GET" });
    if (response.status < 400) html = Application.arrayBufferToUTF8String(buffer);
  } catch (error) {
    if (error instanceof CloudflareError) throw error;
  }
  // Without the page, the web view tries to load it itself.
  const $ = cheerio.load(html ?? "");
  const chapterPath = `/manga/${mangaId}/chapter-${chapterNum}-sub`;
  const bootstrap = buildBootstrap(chapterPath, parsePinnedParserKey($), html != undefined);
  $("head").prepend(`<script>${bootstrap}</script>`);

  const raw = await Application.executeInWebView({
    source: { html: $.html(), baseUrl: entryUrl, loadCSS: false, loadImages: false, userAgent },
    inject: `return window.__allMangaResult__`,
    storage: { cookies },
  });

  if (typeof raw.result !== "string" || raw.result.length === 0) return [];

  // chapterPages may be top-level or nested under a GraphQL `data` envelope.
  const root = JSON.parse(raw.result) as Payload & { data?: Payload };
  return (root.chapterPages ?? root.data?.chapterPages)?.edges ?? [];
}
