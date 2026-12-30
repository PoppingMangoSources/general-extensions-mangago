/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";
import { compileFunction } from "node:vm";

import * as cheerio from "cheerio";
import type { Element } from "domhandler";

import { ToonkotsuInterceptor } from "../../src/Toonkotsu/network";

// Stands in for the app's WebView: runs the source's own script against a page whose canvas
// records what is drawn. The app's own canvas is left out, so using it fails the test.
type Draw = [image: string, x: number, y: number, width: number, height: number];
const seen = { open: 0, mostOpen: 0, sizes: [] as number[][] };

const element = (node: Element) => ({
  id: node.attribs["id"] ?? "",
  tagName: node.name,
  getAttribute: (name: string) => node.attribs[name] ?? null,
});

const runScript = async (script: string): Promise<unknown> => {
  const draws: Draw[] = [];
  class FakeParser {
    parseFromString(svg: string) {
      const $ = cheerio.load(svg, { xml: true });
      return {
        documentElement: element($("svg")[0] as Element),
        querySelectorAll: (selector: string) =>
          $(selector)
            .toArray()
            .map((node) => element(node as Element)),
      };
    }
  }
  class FakeImage {
    src = "";
    decode() {
      return this.src.includes("broken") ? Promise.reject(new Error("bad")) : Promise.resolve();
    }
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: (image: FakeImage, ...at: [number, number, number, number]) =>
        draws.push([image.src, ...at]),
    }),
    toDataURL: () => {
      seen.sizes.push([canvas.width, canvas.height]);
      return `data:image/jpeg;base64,${Buffer.from(JSON.stringify(draws)).toString("base64")}`;
    },
  };
  const run = compileFunction(script, ["DOMParser", "Image", "document"]) as (
    ...scope: unknown[]
  ) => Promise<unknown>;
  return run(FakeParser, FakeImage, { createElement: () => canvas });
};

Object.assign(globalThis, {
  Application: {
    arrayBufferToUTF8String: (data: ArrayBuffer) => Buffer.from(data).toString("utf8"),
    base64Decode: (value: string) => new Uint8Array(Buffer.from(value, "base64")).buffer,
    executeInWebView: async ({ inject }: { inject: string }) => {
      seen.open += 1;
      seen.mostOpen = Math.max(seen.mostOpen, seen.open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      const result = await runScript(inject);
      seen.open -= 1;
      return { result, storage: { cookies: [] } };
    },
  },
});

const interceptor = new ToonkotsuInterceptor("pages");

const read = async (svg: string): Promise<Draw[]> => {
  const drawn = await interceptor.interceptResponse(
    { url: "https://img.toonkotsu.com/api/page/a/data/0", method: "GET" },
    { mimeType: "image/svg+xml", headers: {} } as never,
    new TextEncoder().encode(svg).buffer as ArrayBuffer,
  );
  return JSON.parse(Buffer.from(drawn).toString("utf8")) as Draw[];
};

const page = (...body: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="16000">${body.join("")}</svg>`;

const slice = (id: string, y: number, data = id) =>
  `<image id="${id}" x="0" y="${y}" width="900" height="7990" href="data:${data}"/>`;

void test("a tall page is drawn at its full size, each gap copy under the slices", async () => {
  seen.sizes = [];
  const draws = await read(
    page('<use href="#a" y="10"/><use href="#b" y="-10"/>', slice("a", 0), slice("b", 8010)),
  );
  assert.deepEqual(seen.sizes, [[900, 16000]]);
  assert.deepEqual(draws, [
    ["data:a", 0, 10, 900, 7990],
    ["data:b", 0, 8000, 900, 7990],
    ["data:a", 0, 0, 900, 7990],
    ["data:b", 0, 8010, 900, 7990],
  ]);
});

void test("older markup with xlink:href is drawn too", async () => {
  const draws = await read(
    page('<use xlink:href="#a" y="5"/>', slice("a", 0).replace("href", "xlink:href")),
  );
  assert.deepEqual(
    draws.map(([image, , y]) => [image, y]),
    [
      ["data:a", 5],
      ["data:a", 0],
    ],
  );
});

void test("pages asked for together open one WebView at a time, in order", async () => {
  seen.mostOpen = 0;
  const pages = await Promise.all(["a", "b", "c", "d"].map((id) => read(page(slice(id, 0)))));
  assert.equal(seen.mostOpen, 1);
  assert.deepEqual(
    pages.map(([draw]) => draw?.[0]),
    ["data:a", "data:b", "data:c", "data:d"],
  );
});

void test("a page that cannot be drawn fails alone, with a reason", async () => {
  const [bad, good] = await Promise.allSettled([
    read(page(slice("a", 0, "broken"))),
    read(page(slice("a", 0))),
  ]);
  assert.equal(bad.status, "rejected");
  assert.match(String(bad.status === "rejected" && bad.reason), /could not be drawn/);
  assert.equal(good.status, "fulfilled");
});
