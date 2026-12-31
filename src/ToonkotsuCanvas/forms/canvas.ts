/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { ButtonRow, Form, InputRow, LabelRow, Section } from "@paperback/types";

const LAST_STEP = "canvas_test_last_step";
const FINISHED = "finished";

const CLASSES = [
  "Image",
  "HTMLImageElement",
  "HTMLCanvasElement",
  "CanvasRenderingContext2D",
  "OffscreenCanvas",
  "ImageData",
  "ImageBitmap",
  "createImageBitmap",
  "Blob",
  "FinalizationRegistry",
];

type Members = Record<string, unknown>;

const globals = globalThis as unknown as Members;

const prototypeOf = (value: unknown): unknown => Object.getPrototypeOf(value) as unknown;

// Native members can sit on the object or anywhere up its prototype chain.
const memberNames = (value: unknown): string[] => {
  const names = new Set<string>();
  let current = value;
  while (current && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) names.add(name);
    current = prototypeOf(current);
  }
  return [...names].filter((name) => name !== "constructor").sort();
};

const nativeFunctions = (): string[] =>
  memberNames(Application).map((name) => {
    const member = (Application as unknown as Members)[name];
    return typeof member === "function" ? `${name}(${member.length})` : `${name}: ${typeof member}`;
  });

// The app's canvas is JavaScript over native functions, so its own code shows how they are called.
const sourceOf = (type: unknown): string => {
  if (typeof type !== "function") return typeof type;
  const parts = [String(type)];
  const prototype = type.prototype as object | undefined;
  const members: Record<string, PropertyDescriptor> = prototype
    ? Object.getOwnPropertyDescriptors(prototype)
    : {};
  for (const [name, member] of Object.entries(members)) {
    for (const part of Object.values(member) as unknown[]) {
      // A class already prints its own methods.
      if (typeof part === "function" && part !== type && !parts[0]?.includes(String(part))) {
        parts.push(`${name} = ${String(part)}`);
      }
    }
  }
  return parts.join("\n");
};

const contextSource = (): string => {
  const canvas = new HTMLCanvasElement();
  canvas.width = 8;
  canvas.height = 8;
  const context = canvas.getContext("2d");
  return [
    `canvas: ${memberNames(canvas).join(", ")}`,
    `context: ${memberNames(context).join(", ")}`,
    sourceOf((context as unknown as Members | null)?.["constructor"]),
  ].join("\n");
};

const steps = (): [string, () => string][] => [
  ["Native functions", () => nativeFunctions().join(", ")],
  ...CLASSES.map((name): [string, () => string] => [name, () => sourceOf(globals[name])]),
  ["Canvas context", contextSource],
];

export class CanvasTestForm extends Form {
  private names: string[] = [];
  private report = "";

  override getSections() {
    const last = Application.getState(LAST_STEP) as string | undefined;
    return [
      Section(
        {
          id: "canvas_test",
          header: "Native Canvas Test",
          footer: "Tap Run Test, then hold the text in Report, choose Select All and Copy.",
        },
        [
          ButtonRow("run_canvas_test", {
            title: "Run Test",
            onSelect: Application.Selector(this as CanvasTestForm, "handleRun"),
          }),
          ...(last && last !== FINISHED
            ? [LabelRow("canvas_test_stopped", { title: "The app closed during", subtitle: last })]
            : []),
          ...(this.report
            ? [
                InputRow("canvas_test_report", {
                  title: "Report",
                  value: this.report,
                  onValueChange: Application.Selector(this as CanvasTestForm, "handleReport"),
                }),
              ]
            : []),
        ],
      ),
      ...(this.names.length
        ? [
            Section(
              { id: "canvas_test_names", header: "Canvas Functions" },
              this.names.map((title, index) => LabelRow(`canvas_test_name_${index}`, { title })),
            ),
          ]
        : []),
    ];
  }

  async handleRun(): Promise<void> {
    const results: Record<string, string> = {};
    for (const [title, run] of steps()) {
      // Saved before the step runs, so one that closes the app is named the next time this opens.
      Application.setState(title, LAST_STEP);
      try {
        results[title] = run();
      } catch (error) {
        results[title] = `Error: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    Application.setState(FINISHED, LAST_STEP);
    this.names = nativeFunctions().filter((name) => name.startsWith("canvas_"));
    // One line, because an input row drops line breaks.
    this.report = JSON.stringify(results);
    this.reloadForm();
  }

  async handleReport(): Promise<void> {}
}
