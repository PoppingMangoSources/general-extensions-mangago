/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

export interface Slice {
  id: string;
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
  copies: number[];
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const number = (tag: string, name: string) => Number(attribute(tag, name)) || 0;

const tags = (svg: string, name: string) =>
  [...svg.matchAll(new RegExp(`<${name}\\s[^>]*>`, "g"))].map(([tag]) => tag);

// Each slice has shifted copies, listed by where they start, that only show in the gaps between
// slices.
export const parseSlices = (svg: string) => {
  const page = tags(svg, "svg")[0];
  if (!page) throw new Error("Toonkotsu sent a page that could not be read.");
  const href = (tag: string) => attribute(tag, "href") ?? attribute(tag, "xlink:href") ?? "";
  const copies = tags(svg, "use").map((tag) => ({ id: href(tag), shift: number(tag, "y") }));
  const slices: Slice[] = tags(svg, "image").map((tag) => {
    const id = attribute(tag, "id") ?? "";
    const y = number(tag, "y");
    return {
      id,
      href: href(tag),
      x: number(tag, "x"),
      y,
      width: number(tag, "width"),
      height: number(tag, "height"),
      copies: copies.filter((copy) => copy.id === `#${id}`).map(({ shift }) => y + shift),
    };
  });
  return { width: number(page, "width"), height: number(page, "height"), slices };
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Toonkotsu sent a page slice that could not be read."));
    image.src = src;
    if (image.complete && image.naturalWidth > 0) resolve(image);
  });

const createCanvas = (width: number, height: number) => {
  const canvas = new HTMLCanvasElement();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This version of Paperback cannot draw Toonkotsu's tall pages.");
  return { canvas, context };
};

// Only the pixels leave, so a slice's image and canvas are let go before the next is read.
const readPixels = async ({ href, width, height }: Slice): Promise<Uint8ClampedArray> => {
  const image = await loadImage(href);
  const { context } = createCanvas(width, height);
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
};

const base64ToArrayBuffer = (value: string): ArrayBuffer => {
  const decoded = Application.base64Decode(value);
  if (typeof decoded !== "string") return decoded;
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes.buffer;
};

// The app's canvas only reliably draws a whole image at the origin, and keeps pixels bottom row
// first, so each slice is drawn alone and its rows are copied into the page by hand.
export const stitchSlices = async (svg: string): Promise<ArrayBuffer> => {
  const { width, height, slices } = parseSlices(svg);
  const stride = width * 4;
  const pixels = new Uint8ClampedArray(stride * height);
  for (const slice of slices) {
    const drawn = await readPixels(slice);
    const columns = Math.max(0, Math.min(slice.width, width - slice.x)) * 4;
    const covered = (row: number) =>
      slices.some(
        ({ x, y, width: across, height: down }) =>
          row >= y && row < y + down && x <= slice.x && x + across >= slice.x + slice.width,
      );
    for (const top of [...slice.copies, slice.y]) {
      for (let row = 0; row < slice.height; row++) {
        const target = top + row;
        if (target < 0 || target >= height || (top !== slice.y && covered(target))) continue;
        const from = (slice.height - 1 - row) * slice.width * 4;
        pixels.set(
          drawn.subarray(from, from + columns),
          (height - 1 - target) * stride + slice.x * 4,
        );
      }
    }
  }
  const { canvas, context } = createCanvas(width, height);
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  const dataUrl = canvas.toDataURL("image/jpeg");
  return base64ToArrayBuffer(dataUrl.slice(dataUrl.indexOf(",") + 1));
};
