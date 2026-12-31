/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { ButtonRow, Form, LabelRow, Section } from "@paperback/types";

import { base64ToArrayBuffer } from "../utils";

// 8 x 8 images: red over blue, and green over white.
const FIRST_IMAGE =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR42mP4z8CAFTFQUYKqhmGXAADpMD/BcEiM2AAAAABJRU5ErkJggg==";
const SECOND_IMAGE =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFUlEQVR42mNg+M+AHVFR4j8OQEUJAF1zf4G9q8N5AAAAAElFTkSuQmCC";
const LAST_STEP = "canvas_test_last_step";
const FINISHED = "finished";

type Callable = (...args: unknown[]) => unknown;

const app = () => Application as unknown as Record<string, unknown>;
const globals = globalThis as unknown as Record<string, unknown>;

// Native members can sit on the object or anywhere up its prototype chain.
const memberNames = (value: unknown): string[] => {
  const names = new Set<string>();
  let current: unknown = value;
  while (current && current !== Object.prototype && current !== Function.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) names.add(name);
    current = Object.getPrototypeOf(current);
  }
  return [...names].filter((name) => name !== "constructor").sort();
};

const describe = (value: unknown): string => {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    return `${typeof value}: ${String(value).slice(0, 80)}`;
  }
  if (value instanceof ArrayBuffer) return `ArrayBuffer, ${value.byteLength} bytes`;
  const names = memberNames(value).map((name) => {
    const member = (value as Record<string, unknown>)[name];
    return typeof member === "function"
      ? `${name}()`
      : `${name}: ${typeof member === "number" ? member : typeof member}`;
  });
  return `${Object.prototype.toString.call(value)} ${names.join(", ") || "no members"}`;
};

const createCanvas = (options: unknown): unknown => {
  const create = app()["graphics_createCanvas"];
  if (typeof create !== "function") throw new Error("graphics_createCanvas is not in this app");
  return (create as Callable).call(Application, options);
};

// The proposal's example, on 8 x 8: swap the top half and the bottom half.
const SWAP = {
  size: { width: 8, height: 8 },
  blits: [
    { srcRect: [0, 0, 8, 4], dstRect: [0, 4] },
    { srcRect: [0, 4, 8, 4], dstRect: [0, 0] },
  ],
};

const steps = (): [string, () => unknown][] => {
  const first = base64ToArrayBuffer(FIRST_IMAGE);
  const second = base64ToArrayBuffer(SECOND_IMAGE);
  const legacy = globals["App"] as Record<string, unknown> | undefined;
  return [
    ["Application.graphics_createCanvas", () => typeof app()["graphics_createCanvas"]],
    ["App.createPBCanvas", () => typeof legacy?.["createPBCanvas"]],
    ["App.createPBImage", () => typeof legacy?.["createPBImage"]],
    [
      "Native functions",
      () =>
        memberNames(Application)
          .filter((name) => name.includes("_"))
          .join(", ") || "none listed",
    ],
    ["One image, ArrayBuffer", () => createCanvas({ src: first, ...SWAP })],
    ["One image, base64", () => createCanvas({ src: FIRST_IMAGE, ...SWAP })],
    ["Two images, src list", () => createCanvas({ src: [first, second], ...SWAP })],
    [
      "Two images, src in each blit",
      () =>
        createCanvas({
          size: { width: 8, height: 16 },
          blits: [
            { src: first, srcRect: [0, 0, 8, 8], dstRect: [0, 0] },
            { src: second, srcRect: [0, 0, 8, 8], dstRect: [0, 8] },
          ],
        }),
    ],
    ["Empty canvas", () => createCanvas({ size: { width: 8, height: 16 }, blits: [] })],
  ];
};

export class CanvasTestForm extends Form {
  private results: { title: string; result: string }[] = [];

  override getSections() {
    const last = Application.getState(LAST_STEP) as string | undefined;
    return [
      Section(
        {
          id: "canvas_test",
          header: "Native Canvas Test",
          footer: "Tap once, then send a screenshot of everything listed below.",
        },
        [
          ButtonRow("run_canvas_test", {
            title: "Run Test",
            onSelect: Application.Selector(this as CanvasTestForm, "handleRun"),
          }),
          ...(last && last !== FINISHED
            ? [LabelRow("canvas_test_stopped", { title: "The app closed during", subtitle: last })]
            : []),
        ],
      ),
      ...(this.results.length
        ? [
            Section(
              { id: "canvas_test_results", header: "Results" },
              this.results.map(({ title, result }, index) =>
                LabelRow(`canvas_test_result_${index}`, { title, subtitle: result }),
              ),
            ),
          ]
        : []),
    ];
  }

  async handleRun(): Promise<void> {
    this.results = [];
    for (const [title, run] of steps()) {
      // Saved before the call, so a step that closes the app is named the next time this opens.
      Application.setState(title, LAST_STEP);
      let result: string;
      try {
        result = describe(await run());
      } catch (error) {
        result = `Error: ${error instanceof Error ? error.message : String(error)}`;
      }
      this.results.push({ title, result });
    }
    Application.setState(FINISHED, LAST_STEP);
    this.reloadForm();
  }
}
