/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

import { ToonkotsuInterceptor } from "../../src/Toonkotsu/network";

// Stands in for the app's canvas, which keeps pixels bottom row first. An image's address is
// `data:{color}`, and every pixel of row `n` from the top reads [color, n, 0, 255].
const seen = { canvases: 0, open: 0, mostOpen: 0 };

class FakeImage {
  onload?: () => void;
  onerror?: () => void;
  complete = false;
  naturalWidth = 0;
  color = 0;
  set src(value: string) {
    this.color = Number(value.slice("data:".length));
    seen.open += 1;
    seen.mostOpen = Math.max(seen.mostOpen, seen.open);
    setTimeout(() => {
      seen.open -= 1;
      if (this.color) this.onload?.();
      else this.onerror?.();
    }, 1);
  }
}

class FakeImageData {
  data: Uint8ClampedArray<ArrayBuffer>;
  constructor(data: Uint8ClampedArray<ArrayBuffer>) {
    this.data = data;
  }
}

class FakeCanvas {
  width = 0;
  height = 0;
  pixels = new Uint8ClampedArray();
  constructor() {
    seen.canvases += 1;
  }
  getContext() {
    return {
      drawImage: (image: FakeImage, x: number, y: number, width: number, height: number) => {
        assert.deepEqual([x, y, width, height], [0, 0, this.width, this.height]);
        this.pixels = new Uint8ClampedArray(width * height * 4);
        for (let row = 0; row < height; row++) {
          for (let column = 0; column < width; column++) {
            this.pixels.set([image.color, row, 0, 255], ((height - 1 - row) * width + column) * 4);
          }
        }
      },
      getImageData: () => ({ data: this.pixels }),
      putImageData: (image: FakeImageData) => {
        this.pixels = image.data;
      },
    };
  }
  toDataURL() {
    return `data:image/jpeg;base64,${Buffer.from(this.pixels).toString("base64")}`;
  }
}

Object.assign(globalThis, {
  Image: FakeImage,
  ImageData: FakeImageData,
  HTMLCanvasElement: FakeCanvas,
  Application: {
    arrayBufferToUTF8String: (data: ArrayBuffer) => Buffer.from(data).toString("utf8"),
    base64Decode: (value: string) => new Uint8Array(Buffer.from(value, "base64")).buffer,
  },
});

const interceptor = new ToonkotsuInterceptor("pages");

const read = (data: ArrayBuffer) =>
  interceptor.interceptResponse(
    { url: "https://img.toonkotsu.com/api/page/a/data/0", method: "GET" },
    { mimeType: "image/svg+xml", headers: {} } as never,
    data,
  );

const page = (width: number, height: number, ...body: string[]) =>
  new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body.join("")}</svg>`,
  ).buffer as ArrayBuffer;

const slice = (id: string, y: number, height: number, color: number) =>
  `<image id="${id}" x="0" y="${y}" width="2" height="${height}" href="data:${color}"/>`;

/** The first column from the top, as [color, source row]. */
const column = (data: ArrayBuffer, width: number) => {
  const pixels = new Uint8Array(data);
  const rows = pixels.length / (width * 4);
  return Array.from({ length: rows }, (_, row) => {
    const at = (rows - 1 - row) * width * 4;
    return [pixels[at], pixels[at + 1]];
  });
};

void test("a copy fills the gap below its slice and never covers another slice", async () => {
  const drawn = await read(
    page(2, 7, '<use href="#a" y="1"/>', slice("a", 0, 3, 10), slice("b", 4, 3, 20)),
  );
  assert.deepEqual(column(drawn, 2), [
    [10, 0],
    [10, 1],
    [10, 2],
    [10, 2],
    [20, 0],
    [20, 1],
    [20, 2],
  ]);
});

void test("each slice is decoded once, however many copies it has", async () => {
  seen.canvases = 0;
  await read(
    page(
      2,
      6,
      '<use href="#a" y="1"/><use href="#a" y="-1"/><use href="#b" y="1"/><use href="#b" y="-1"/>',
      slice("a", 0, 3, 10),
      slice("b", 3, 3, 20),
    ),
  );
  // One for each slice and one for the page.
  assert.equal(seen.canvases, 3);
});

void test("pages asked for together are drawn one at a time, in order", async () => {
  seen.mostOpen = 0;
  const pages = await Promise.all(
    [10, 20, 30, 40].map((color) => read(page(2, 1, slice("a", 0, 1, color)))),
  );
  assert.equal(seen.mostOpen, 1);
  assert.deepEqual(
    pages.map((data) => column(data, 2)[0]?.[0]),
    [10, 20, 30, 40],
  );
});

void test("a page that cannot be read fails alone", async () => {
  const [bad, good] = await Promise.allSettled([
    read(page(2, 1, slice("a", 0, 1, 0))),
    read(page(2, 1, slice("a", 0, 1, 10))),
  ]);
  assert.equal(bad.status, "rejected");
  assert.equal(good.status, "fulfilled");
});
