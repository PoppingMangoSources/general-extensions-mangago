// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Request, Response } from "@paperback/types";

type Selector = { target: object; method: string };

const interceptors = new Map<string, [Selector, Selector]>();
const call = ({ target, method }: Selector, ...args: unknown[]) =>
  (target as Record<string, (...args: unknown[]) => unknown>)[method]!(...args);

// Sends each request through the registered interceptors like the app, where registering one replaces
// the one that has the same ID.
export const requestApp = (send: (request: Request) => Promise<[Response, unknown]>) => ({
  Selector: (target: object, method: string): Selector => ({ target, method }),
  registerInterceptor: (id: string, onRequest: Selector, onResponse: Selector) => {
    interceptors.delete(id);
    interceptors.set(id, [onRequest, onResponse]);
  },
  unregisterInterceptor: (id: string) => {
    interceptors.delete(id);
  },
  scheduleRequest: async (original: Request) => {
    let request = original;
    for (const [onRequest] of interceptors.values())
      request = (await call(onRequest, request)) as Request;
    let [response, data] = await send(request);
    for (const [, onResponse] of [...interceptors.values()].reverse())
      data = await call(onResponse, request, response, data);
    return [response, data];
  },
});

export const interceptorIds = () => [...interceptors.keys()];
