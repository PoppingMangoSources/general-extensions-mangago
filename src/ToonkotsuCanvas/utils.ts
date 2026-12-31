/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

// The functions under the app's canvas, which the SDK does not declare. Pixels are four bytes each.
interface NativeCanvas {
  canvas_decodeImage(image: ArrayBuffer): { buffer: ArrayBuffer; width: number; height: number };
  canvas_toDataURL(
    pixels: ArrayBuffer,
    width: number,
    height: number,
    type: string,
    quality: number,
  ): string | undefined;
}

export interface TallPageLog {
  drawn: number;
  slowest: number;
  last?: string;
  drawing?: string;
}

const TALL_PAGE_LOG = "tall_page_log";
const UNDRAWABLE = "Toonkotsu sent a tall page that could not be drawn.";
// 8 x 8, green over white.
const ROW_ORDER_IMAGE =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFUlEQVR42mNg+M+AHVFR4j8OQEUJAF1zf4G9q8N5AAAAAElFTkSuQmCC";

export const getTallPageLog = (): TallPageLog =>
  (Application.getState(TALL_PAGE_LOG) as TallPageLog | undefined) ?? { drawn: 0, slowest: 0 };

export const setTallPageLog = (log: TallPageLog) => Application.setState(log, TALL_PAGE_LOG);

const native = () => Application as unknown as NativeCanvas;

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const number = (tag: string, name: string) => Math.round(Number(attribute(tag, name)) || 0);

const tags = (svg: string, name: string) =>
  [...svg.matchAll(new RegExp(`<${name}\\s[^>]*>`, "g"))].map(([tag]) => tag);

const href = (tag: string) => attribute(tag, "href") ?? attribute(tag, "xlink:href") ?? "";

// Each slice has shifted copies, listed by where they start, that only show in the gaps between
// slices.
const parseTallPage = (svg: string) => {
  const page = tags(svg, "svg")[0] ?? "";
  const uses = tags(svg, "use");
  const slices = tags(svg, "image").map((tag) => {
    const y = number(tag, "y");
    return {
      image: href(tag),
      x: number(tag, "x"),
      y,
      width: number(tag, "width"),
      height: number(tag, "height"),
      copies: uses
        .filter((use) => href(use) === `#${attribute(tag, "id")}`)
        .map((use) => y + number(use, "y")),
    };
  });
  return { width: number(page, "width"), height: number(page, "height"), slices };
};

const base64ToArrayBuffer = (value: string): ArrayBuffer => {
  const decoded = Application.base64Decode(value);
  if (typeof decoded !== "string") return decoded;
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes.buffer;
};

const decode = (dataUrl: string) => {
  const [, image] = dataUrl.split(";base64,");
  if (!image) throw new Error(UNDRAWABLE);
  return native().canvas_decodeImage(base64ToArrayBuffer(image));
};

const encode = (pixels: ArrayBuffer, width: number, height: number, type: string) =>
  native().canvas_toDataURL(pixels, width, height, type, 0.92) ?? "";

// Whether the app keeps the top row first is not documented, for reading or for writing, and other
// canvas functions of the app keep it last.
export const readRowOrder = () => {
  const { buffer, width, height } = decode(`data:image/png;base64,${ROW_ORDER_IMAGE}`);
  const first = new Uint8Array(buffer)[0];
  const again = new Uint8Array(decode(encode(buffer, width, height, "image/png")).buffer)[0];
  const readsTopFirst = first === 0;
  return { readsTopFirst, writesTopFirst: first === again ? readsTopFirst : !readsTopFirst };
};

const stitch = async ({ width, height, slices }: ReturnType<typeof parseTallPage>) => {
  if (!width || !height || !slices.length) throw new Error(UNDRAWABLE);
  const { readsTopFirst, writesTopFirst } = readRowOrder();
  const page = new Uint32Array(width * height);
  for (const slice of slices) {
    const image = decode(slice.image);
    const pixels = new Uint32Array(image.buffer);
    const stride = pixels.length / image.height;
    const columns = Math.max(0, Math.min(slice.width, width - slice.x));
    const covered = (row: number) =>
      slices.some(
        (other) =>
          row >= other.y &&
          row < other.y + other.height &&
          other.x <= slice.x &&
          other.x + other.width >= slice.x + slice.width,
      );
    for (const top of [...slice.copies, slice.y]) {
      for (let row = 0; row < slice.height; row++) {
        const target = top + row;
        if (target < 0 || target >= height || (top !== slice.y && covered(target))) continue;
        const source = Math.floor((row * image.height) / slice.height);
        const from = (readsTopFirst ? source : image.height - 1 - source) * stride;
        const to = (writesTopFirst ? target : height - 1 - target) * width + slice.x;
        if (image.width === slice.width) {
          page.set(pixels.subarray(from, from + columns), to);
          continue;
        }
        for (let column = 0; column < columns; column++) {
          page[to + column] = pixels[from + Math.floor((column * image.width) / slice.width)] ?? 0;
        }
      }
    }
    // Hands control back, so the app can let go of this slice before the next is decoded.
    await Application.sleep(0);
  }
  const [, image] = encode(page.buffer, width, height, "image/jpeg").split(";base64,");
  if (!image) throw new Error(UNDRAWABLE);
  return base64ToArrayBuffer(image);
};

// The canvas itself is not used: each of its draw calls returns a new copy of the whole page, and
// nothing frees the old one. Decoding slices and encoding the page needs one copy here.
export const drawTallPage = async (svg: string): Promise<ArrayBuffer> => {
  const tallPage = parseTallPage(svg);
  const { width, height, slices } = tallPage;
  const size = `${width} x ${height}, ${slices.length} slices`;
  const { drawn, slowest, last } = getTallPageLog();
  // Saved first, so a page that closes the app is named the next time it opens.
  setTallPageLog({ drawn, slowest, ...(last ? { last } : {}), drawing: size });
  const start = Date.now();
  try {
    const image = await stitch(tallPage);
    const time = Date.now() - start;
    setTallPageLog({
      drawn: drawn + 1,
      slowest: Math.max(slowest, time),
      last: `${size}, ${time} ms`,
    });
    return image;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    setTallPageLog({ drawn, slowest, last: `${size}, failed: ${reason}` });
    throw error;
  }
};
