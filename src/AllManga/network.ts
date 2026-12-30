// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BasicRateLimiter,
  CloudflareError,
  CookieStorageInterceptor,
  PaperbackInterceptor,
  type Request,
  type Response,
} from "@paperback/types";

import { API_URL, DOMAIN } from "./models";

export const mainRateLimiter = new BasicRateLimiter("main", {
  numberOfRequests: 3,
  bufferInterval: 1,
  ignoreImages: true,
});

export const cookieStorageInterceptor = new CookieStorageInterceptor({ storage: "stateManager" });

class MainInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    const isApi = request.url.startsWith(API_URL);
    const isPage = request.url.startsWith(DOMAIN);

    return {
      ...request,
      headers: {
        ...request.headers,
        ...(isApi && { "content-type": "application/json" }),
        referer: `${DOMAIN}/`,
        origin: DOMAIN,
        "user-agent": await Application.getDefaultUserAgent(),
        accept: isApi
          ? "application/json, */*;q=0.8"
          : isPage
            ? "text/html,application/xhtml+xml,*/*;q=0.8"
            : "image/avif,image/webp,image/*,*/*;q=0.8",
      },
    };
  }

  override async interceptResponse(
    _request: Request,
    _response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    return data;
  }
}

export const mainInterceptor = new MainInterceptor("main");

export async function makeRequest(request: Request): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const [response, buffer] = await Application.scheduleRequest(request);

    if (response.headers["cf-mitigated"] === "challenge") {
      throw new CloudflareError({
        // The API has its own domain, so its challenge can't be solved on the website
        url: request.url,
        method: "GET",
        headers: { "user-agent": await Application.getDefaultUserAgent() },
      });
    }

    const body = Application.arrayBufferToUTF8String(buffer);
    // The API tells quick requests how long to wait, with the status of a successful request
    const wait = /Too many requests, please try again in (\d+) second/.exec(body)?.[1];
    if (wait && attempt < 6) {
      await Application.sleep(Number(wait));
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Request to ${request.url} failed with status ${response.status}`);
    }
    return body;
  }
}
