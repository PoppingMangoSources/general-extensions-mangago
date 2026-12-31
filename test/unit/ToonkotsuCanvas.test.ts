import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { CanvasTestForm } from "../../src/ToonkotsuCanvas/forms/canvas";
import { ToonkotsuInterceptor } from "../../src/ToonkotsuCanvas/network";
import { getTallPageLog } from "../../src/ToonkotsuCanvas/utils";

// Stands in for the app's native functions. An image is "IMG", its width and height, then its
// pixels from the top row. The app may hand pixels over, or take them, from the bottom row.
const app = { readsTopFirst: true, writesTopFirst: true, open: 0, mostOpen: 0 };
const state = new Map<string, unknown>();

const flip = (pixels: Buffer, width: number) => {
  const rows: Buffer[] = [];
  for (let at = 0; at < pixels.length; at += width * 4) {
    rows.unshift(pixels.subarray(at, at + width * 4));
  }
  return Buffer.concat(rows);
};

const toArrayBuffer = (bytes: Buffer) => new Uint8Array(bytes).buffer;

const makeImage = (width: number, pixels: Buffer) => {
  const header = Buffer.alloc(7);
  header.write("IMG");
  header.writeUInt16BE(width, 3);
  header.writeUInt16BE(pixels.length / width / 4, 5);
  return Buffer.concat([header, pixels]);
};

/** Every pixel of row `n` from the top is [color, n, column, 255]. */
const paint = (width: number, height: number, color: number) => {
  const pixels: number[] = [];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) pixels.push(color, row, column, 255);
  }
  return Buffer.from(pixels);
};

const readImage = (data: ArrayBuffer) => {
  const bytes = Buffer.from(data);
  assert.equal(bytes.toString("latin1", 0, 3), "IMG");
  return { width: bytes.readUInt16BE(3), height: bytes.readUInt16BE(5), pixels: bytes.subarray(7) };
};

beforeEach(() => {
  Object.assign(app, { readsTopFirst: true, writesTopFirst: true, open: 0, mostOpen: 0 });
  state.clear();
  Object.assign(globalThis, {
    Application: {
      getState: (key: string) => state.get(key),
      setState: (value: unknown, key: string) => state.set(key, value),
      Selector: (_: unknown, name: string) => name,
      arrayBufferToUTF8String: (data: ArrayBuffer) => Buffer.from(data).toString("utf8"),
      base64Decode: (value: string) => toArrayBuffer(Buffer.from(value, "base64")),
      sleep: async () => {
        app.open += 1;
        app.mostOpen = Math.max(app.mostOpen, app.open);
        await new Promise((resolve) => setTimeout(resolve, 1));
        app.open -= 1;
      },
      canvas_decodeImage: (data: ArrayBuffer) => {
        const isMark = Buffer.from(data).toString("latin1", 1, 4) === "PNG";
        const { width, height, pixels } = isMark
          ? {
              width: 8,
              height: 8,
              pixels: Buffer.concat([
                Buffer.from(Array.from({ length: 32 }, () => [0, 255, 0, 255]).flat()),
                Buffer.alloc(128, 255),
              ]),
            }
          : readImage(data);
        const buffer = toArrayBuffer(app.readsTopFirst ? pixels : flip(pixels, width));
        return { width, height, buffer };
      },
      canvas_toDataURL: (data: ArrayBuffer, width: number, height: number, type: string) => {
        assert.equal(data.byteLength, width * height * 4);
        const pixels = Buffer.from(data);
        const image = makeImage(width, app.writesTopFirst ? pixels : flip(pixels, width));
        return `data:${type};base64,${image.toString("base64")}`;
      },
    },
  });
});

const interceptor = new ToonkotsuInterceptor("pages");

const read = (svg: string) =>
  interceptor.interceptResponse(
    { url: "https://img.toonkotsu.com/api/page/a/data/0", method: "GET" },
    { mimeType: "image/svg+xml", headers: {} } as never,
    toArrayBuffer(Buffer.from(svg)),
  );

const page = (width: number, height: number, ...body: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body.join("")}</svg>`;

const slice = (id: string, y: number, height: number, color: number, scale = 1) => {
  const image = makeImage(2 * scale, paint(2 * scale, height * scale, color)).toString("base64");
  return `<image id="${id}" x="0" y="${y}" width="2" height="${height}" href="data:image/webp;base64,${image}"/>`;
};

/** One column from the top, as [color, source row, source column]. */
const column = (data: ArrayBuffer, at = 0) => {
  const { width, height, pixels } = readImage(data);
  return Array.from({ length: height }, (_, row) => [
    ...pixels.subarray((row * width + at) * 4, (row * width + at) * 4 + 3),
  ]);
};

void test("slices and their copies land in place, whichever row the app keeps first", async () => {
  for (const readsTopFirst of [true, false]) {
    for (const writesTopFirst of [true, false]) {
      Object.assign(app, { readsTopFirst, writesTopFirst });
      const drawn = await read(
        page(2, 7, '<use href="#a" y="1"/>', slice("a", 0, 3, 10), slice("b", 4, 3, 20)),
      );
      assert.deepEqual(
        column(drawn, 1),
        [
          [10, 0, 1],
          [10, 1, 1],
          [10, 2, 1],
          [10, 2, 1],
          [20, 0, 1],
          [20, 1, 1],
          [20, 2, 1],
        ],
        `reads top first: ${readsTopFirst}, writes top first: ${writesTopFirst}`,
      );
    }
  }
});

void test("a slice stored at twice its drawn size is scaled down", async () => {
  const drawn = await read(page(2, 2, slice("a", 0, 2, 10, 2)));
  assert.deepEqual(column(drawn, 1), [
    [10, 0, 2],
    [10, 2, 2],
  ]);
});

void test("pages asked for together are drawn one at a time and counted", async () => {
  const pages = await Promise.all(
    [10, 20, 30].map((color) => read(page(2, 1, slice("a", 0, 1, color)))),
  );
  assert.equal(app.mostOpen, 1);
  assert.deepEqual(
    pages.map((data) => column(data)[0]?.[0]),
    [10, 20, 30],
  );
  assert.equal(getTallPageLog().drawn, 3);
  assert.equal("drawing" in getTallPageLog(), false);
});

void test("a page that cannot be drawn fails alone and says why", async () => {
  const [bad, good] = await Promise.allSettled([
    read(page(2, 1, '<image id="a" x="0" y="0" width="2" height="1" href="nothing"/>')),
    read(page(2, 1, slice("a", 0, 1, 10))),
  ]);
  assert.equal(bad.status, "rejected");
  assert.equal(good.status, "fulfilled");
  assert.equal(getTallPageLog().drawn, 1);
});

void test("the form shows the row order and a page that closed the app", () => {
  app.writesTopFirst = false;
  state.set("tall_page_log", { drawn: 4, slowest: 90, drawing: "900 x 16000, 10 slices" });
  const rows = JSON.stringify(new CanvasTestForm().getSections());
  assert.match(rows, /Reads top first, writes bottom first/);
  assert.match(rows, /Not Finished.*900 x 16000, 10 slices/);
});
