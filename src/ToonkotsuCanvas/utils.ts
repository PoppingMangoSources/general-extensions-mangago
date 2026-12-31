/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { BASE_URL } from "./models";

// Paints a tall page's slices in the SVG's order. Each slice has shifted copies, listed before it,
// that only show in the gaps between slices.
const drawScript = (svg: string) => `
  return (async () => {
    const page = new DOMParser().parseFromString(${JSON.stringify(svg)}, "image/svg+xml");
    const number = (element, name) => Number(element.getAttribute(name)) || 0;
    const href = (element) =>
      element.getAttribute("href") ?? element.getAttribute("xlink:href") ?? "";
    const canvas = document.createElement("canvas");
    canvas.width = number(page.documentElement, "width");
    canvas.height = number(page.documentElement, "height");
    const context = canvas.getContext("2d");
    const slices = new Map();
    for (const element of page.querySelectorAll("image")) {
      const image = new Image();
      image.src = href(element);
      await image.decode();
      slices.set(element.id, { element, image });
    }
    for (const element of page.querySelectorAll("use, image")) {
      const isCopy = element.tagName === "use";
      const slice = slices.get(isCopy ? href(element).slice(1) : element.id);
      if (!slice) continue;
      context.drawImage(
        slice.image,
        number(slice.element, "x"),
        number(slice.element, "y") + (isCopy ? number(element, "y") : 0),
        number(slice.element, "width"),
        number(slice.element, "height"),
      );
    }
    return canvas.toDataURL("image/jpeg", 0.92);
  })().catch(() => "");
`;

export const base64ToArrayBuffer = (value: string): ArrayBuffer => {
  const decoded = Application.base64Decode(value);
  if (typeof decoded !== "string") return decoded;
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes.buffer;
};

// A page can be 18 times taller than wide. Drawn with the app's own canvas its pixels fill the
// app's memory and iOS closes it; a WebView's memory is not the app's.
export const drawTallPage = async (svg: string): Promise<ArrayBuffer> => {
  const { result } = await Application.executeInWebView({
    source: {
      html: "<!DOCTYPE html><html><body></body></html>",
      baseUrl: `${BASE_URL}/`,
      loadCSS: false,
      loadImages: true,
    },
    inject: drawScript(svg),
    storage: { cookies: [] },
  });
  const [, image] = typeof result === "string" ? result.split(";base64,") : [];
  if (!image) throw new Error("Toonkotsu sent a tall page that could not be drawn.");
  return base64ToArrayBuffer(image);
};
