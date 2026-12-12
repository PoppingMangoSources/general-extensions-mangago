/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

export interface Slice {
  id: string;
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const number = (tag: string, name: string) => Number(attribute(tag, name)) || 0;

const tags = (svg: string, name: string) =>
  [...svg.matchAll(new RegExp(`<${name}\\s[^>]*>`, "g"))].map(([tag]) => tag);

// Each slice has shifted copies that only show in the gaps between slices, so they come first.
export const parseSlices = (svg: string) => {
  const page = tags(svg, "svg")[0];
  if (!page) throw new Error("Toonkotsu sent a page that could not be read.");
  const slices: Slice[] = tags(svg, "image").map((tag) => ({
    id: attribute(tag, "id") ?? "",
    href: attribute(tag, "href") ?? attribute(tag, "xlink:href") ?? "",
    x: number(tag, "x"),
    y: number(tag, "y"),
    width: number(tag, "width"),
    height: number(tag, "height"),
  }));
  const copies = tags(svg, "use").flatMap((tag) => {
    const slice = slices.find(
      ({ id }) => `#${id}` === (attribute(tag, "href") ?? attribute(tag, "xlink:href")),
    );
    return slice ? [{ ...slice, y: slice.y + number(tag, "y") }] : [];
  });
  return {
    width: number(page, "width"),
    height: number(page, "height"),
    draws: [...copies, ...slices],
  };
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Toonkotsu sent a page slice that could not be read."));
    image.src = src;
    if (image.complete && image.naturalWidth > 0) resolve(image);
  });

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
  const { width, height, draws } = parseSlices(svg);
  const stride = width * 4;
  const pixels = new Uint8ClampedArray(stride * height);
  const images = new Map<string, HTMLImageElement>();
  for (const draw of draws) {
    let image = images.get(draw.id);
    if (!image) {
      image = await loadImage(draw.href);
      images.set(draw.id, image);
    }
    const canvas = new HTMLCanvasElement();
    canvas.width = draw.width;
    canvas.height = draw.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This version of Paperback cannot draw Toonkotsu's tall pages.");
    context.drawImage(image, 0, 0, draw.width, draw.height);
    const slice = context.getImageData(0, 0, draw.width, draw.height).data;
    const columns = Math.max(0, Math.min(draw.width, width - draw.x)) * 4;
    for (let row = 0; row < draw.height; row++) {
      const target = draw.y + row;
      if (target < 0 || target >= height) continue;
      const from = (draw.height - 1 - row) * draw.width * 4;
      pixels.set(slice.subarray(from, from + columns), (height - 1 - target) * stride + draw.x * 4);
    }
  }
  const canvas = new HTMLCanvasElement();
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This version of Paperback cannot draw Toonkotsu's tall pages.");
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  const dataUrl = canvas.toDataURL("image/jpeg");
  return base64ToArrayBuffer(dataUrl.slice(dataUrl.indexOf(",") + 1));
};
