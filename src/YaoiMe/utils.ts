/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { SEAL_KEY, SIGN_KEY } from "./models";

const SALT_LENGTH = 16;
const IV_LENGTH = 12;

// Everything signed is ASCII, and the device has no TextEncoder.
function asciiBytes(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

function hexBytes(hex: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));
}

function base64UrlBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const decoded = Application.base64Decode(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return typeof decoded === "string" ? asciiBytes(decoded) : new Uint8Array(decoded);
}

function toBase64Url(bytes: Uint8Array<ArrayBuffer>): string {
  const encoded = Application.base64Encode(bytes.buffer);
  const base64 =
    typeof encoded === "string" ? encoded : Application.arrayBufferToASCIIString(encoded);
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// The reader API answers only a request signed over its path, query included, and its time.
export async function signPath(path: string, time: string): Promise<string> {
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", hexBytes(SIGN_KEY), algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, asciiBytes(`${path} ${time}`));
  return toBase64Url(new Uint8Array(signature));
}

// A sealed page list is a salt, an IV, then AES-GCM over {"p": [hashes]}.
export async function unsealPages(sealed: string): Promise<string[]> {
  const data = base64UrlBytes(sealed);
  const seed = hexBytes(SEAL_KEY);
  const material = new Uint8Array(seed.length + SALT_LENGTH);
  material.set(seed);
  material.set(data.subarray(0, SALT_LENGTH), seed.length);
  const digest = await crypto.subtle.digest("SHA-256", material);
  const key = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: data.slice(SALT_LENGTH, SALT_LENGTH + IV_LENGTH) },
    key,
    data.slice(SALT_LENGTH + IV_LENGTH),
  );
  return (JSON.parse(Application.arrayBufferToUTF8String(plain)) as { p: string[] }).p;
}
