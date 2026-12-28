/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  CloudflareError,
  PaperbackInterceptor,
  type Cookie,
  type Request,
  type Response,
} from "@paperback/types";

import {
  DOMAIN,
  READ_SITE_PAGE,
  SITE_PAGE_SETTLE_MS,
  SITE_PAGE_TIMEOUT_MS,
  type SitePageKind,
} from "./models";

const IMAGE_REGEX = /\/uploads\/|\.(?:avif|gif|jpe?g|png|webp)(?:[?#]|$)/i;

// The app's own user agent leaves out the Safari tokens a real browser sends, which the site refuses.
// The same completed agent is used for every request and WebView, so a pass earned in one is accepted
// by the other.
const completeMobileSafariUserAgent = (userAgent: string): string => {
  if (!/\b(?:iPhone|iPad|iPod)\b/.test(userAgent) || /\bSafari\//.test(userAgent)) {
    return userAgent;
  }
  const os = /\bOS (\d+)[_.](\d+)/.exec(userAgent);
  const version = os ? `${os[1]}.${os[2]}` : "18.0";
  const withVersion = /\bVersion\//.test(userAgent)
    ? userAgent
    : userAgent.replace(/\sMobile\//, ` Version/${version} Mobile/`);
  return /\bSafari\//.test(withVersion) ? withVersion : `${withVersion} Safari/604.1`;
};

let userAgentPromise: Promise<string> | undefined;

export const getUserAgent = (): Promise<string> =>
  (userAgentPromise ??= Application.getDefaultUserAgent().then(completeMobileSafariUserAgent));

// The headers a browser sends when it opens a page, which the site checks for.
const DOCUMENT_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "upgrade-insecure-requests": "1",
} as const;

export class TempleScanInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    // Some covers live on third-party hosts whose hotlink protection swaps in
    // a placeholder when a foreign referer is attached; only claim the site
    // as referer on its own hosts. Cloudflare blocks requests that carry an
    // Origin header, so never send one. The image host refuses a browser's image
    // headers from a client that is not one, so images carry only the referer.
    const firstParty = /^https:\/\/(?:[a-z0-9-]+\.)*temple(?:comic|toons)\.com\//i.test(
      request.url,
    );

    return {
      ...request,
      headers: {
        ...request.headers,
        ...(firstParty ? { referer: `${DOMAIN}/` } : {}),
        ...(!IMAGE_REGEX.test(request.url) && request.url.startsWith(`${DOMAIN}/`)
          ? DOCUMENT_HEADERS
          : {}),
        "user-agent": await getUserAgent(),
      },
    };
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    if (response.headers?.["cf-mitigated"] === "challenge") {
      throw new CloudflareError({
        url: `${DOMAIN}/`,
        method: "GET",
        headers: {
          "user-agent": await getUserAgent(),
        },
      });
    }
    return data;
  }
}

// Without this an error body reaches the parsers as "no data".
const assertOk = (url: string, status: number): void => {
  if (status === 404) throw new Error(`Content not found: ${url}`);
  if (status < 200 || status >= 300) {
    throw new Error(`Request failed with status ${status}: ${url}`);
  }
};

export const fetchHtml = async (url: string): Promise<string> => {
  const [response, buffer] = await Application.scheduleRequest({ url, method: "GET" });
  assertOk(url, response.status);
  return Application.arrayBufferToUTF8String(buffer);
};

// The page is run in a WebView so the site's app hydrates and its state can be read. The result is
// null when the page settles without the data, as a locked chapter does.
export const readSitePage = async (
  html: string,
  url: string,
  kind: SitePageKind,
  cookies: Cookie[],
  settles: boolean,
): Promise<unknown> => {
  const { result } = await Application.executeInWebView({
    source: {
      html,
      baseUrl: url,
      loadCSS: false,
      loadImages: false,
      userAgent: await getUserAgent(),
    },
    // Serialized in the page, since the WebView writes large numbers in exponent form.
    inject: `
      const read = ${READ_SITE_PAGE};
      return new Promise((resolve) => {
        const started = Date.now();
        const poll = () => {
          const elapsed = Date.now() - started;
          const page = read(${JSON.stringify(kind)}, ${settles} && elapsed >= ${SITE_PAGE_SETTLE_MS});
          if (page) resolve(JSON.stringify(page.data));
          else if (elapsed >= ${SITE_PAGE_TIMEOUT_MS}) resolve(null);
          else setTimeout(poll, 250);
        };
        poll();
      });
    `,
    storage: { cookies },
  });
  if (typeof result !== "string") {
    throw new Error(`Temple Scan: the page did not load its data in time: ${url}`);
  }
  try {
    return JSON.parse(result) as unknown;
  } catch (error) {
    throw new Error(`Temple Scan: could not read the page data for ${url}`, { cause: error });
  }
};
