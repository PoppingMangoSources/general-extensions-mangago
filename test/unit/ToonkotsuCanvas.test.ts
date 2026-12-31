import assert from "node:assert/strict";
import { test } from "node:test";

const state = new Map<string, unknown>();
const calls: Record<string, unknown>[] = [];

const install = (extra: Record<string, unknown>) => {
  state.clear();
  calls.length = 0;
  Object.assign(globalThis, {
    Application: {
      getState: (key: string) => state.get(key),
      setState: (value: unknown, key: string) => state.set(key, value),
      base64Decode: (value: unknown) =>
        typeof value === "string" ? Buffer.from(value, "base64") : value,
      Selector: (_: unknown, name: string) => name,
      ...extra,
    },
  });
};

const { CanvasTestForm } = await import("../../src/ToonkotsuCanvas/forms/canvas");

const open = () => {
  const form = new CanvasTestForm();
  form.reloadForm = () => undefined;
  const rows = () => JSON.stringify(form.getSections());
  return { form, rows };
};

void test("an app without the native canvas reports that and finishes", async () => {
  install({});
  const { form, rows } = open();
  await form.handleRun();
  assert.match(rows(), /"subtitle":"string: undefined"/);
  assert.match(rows(), /graphics_createCanvas is not in this app/);
  assert.equal(state.get("canvas_test_last_step"), "finished");
});

void test("an app with it reports what each call returned", async () => {
  install({
    graphics_createCanvas(options: Record<string, unknown>) {
      calls.push(options);
      return { width: 8, encode: () => undefined };
    },
  });
  const { form, rows } = open();
  await form.handleRun();
  assert.equal(calls.length, 5);
  assert.match(rows(), /encode\(\), width: 8/);
  assert.match(rows(), /graphics_createCanvas/);
});

void test("a step that closed the app is named the next time", () => {
  install({});
  state.set("canvas_test_last_step", "Two images, src list");
  const text = open().rows();
  assert.match(text, /The app closed during/);
  assert.match(text, /Two images, src list/);
});
