import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { CanvasTestForm } from "../../src/ToonkotsuCanvas/forms/canvas";

const state = new Map<string, unknown>();

class FakeContext {
  drawImage(image: unknown) {
    return `canvas_drawImage ${String(image)}`;
  }
}

function FakeCanvas() {}
Object.defineProperty(FakeCanvas.prototype, "getContext", {
  enumerable: true,
  value: function getContext() {
    return new FakeContext();
  },
});

beforeEach(() => {
  state.clear();
  Object.assign(globalThis, {
    Application: {
      getState: (key: string) => state.get(key),
      setState: (value: unknown, key: string) => state.set(key, value),
      Selector: (_: unknown, name: string) => name,
      canvas_create: (width: number, height: number) => width * height,
      canvas_release: (id: number) => id,
    },
    HTMLCanvasElement: FakeCanvas,
  });
});

const open = () => {
  const form = new CanvasTestForm();
  form.reloadForm = () => undefined;
  return { form, rows: () => JSON.stringify(form.getSections()) };
};

void test("the report lists every native function and the canvas code in full", async () => {
  const { form, rows } = open();
  await form.handleRun();
  assert.match(rows(), /"title":"canvas_create\(2\)"/);
  assert.match(rows(), /"title":"canvas_release\(1\)"/);
  assert.match(rows(), /getContext = function getContext/);
  assert.match(rows(), /canvas_drawImage \$\{String\(image\)\}/);
  assert.equal(state.get("canvas_test_last_step"), "finished");
});

void test("a class the app lacks does not stop the report", async () => {
  Object.assign(globalThis, { HTMLCanvasElement: undefined });
  const { form, rows } = open();
  await form.handleRun();
  assert.match(rows(), /Canvas context[^}]*Error: /);
  assert.equal(state.get("canvas_test_last_step"), "finished");
});

void test("a step that closed the app is named the next time", () => {
  state.set("canvas_test_last_step", "Canvas context");
  assert.match(open().rows(), /The app closed during.*Canvas context/);
});
