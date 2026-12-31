/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import { ButtonRow, Form, LabelRow, Section } from "@paperback/types";

import { getTallPageLog, readRowOrder, setTallPageLog } from "../utils";

const describeRowOrder = (): string => {
  try {
    const { readsTopFirst, writesTopFirst } = readRowOrder();
    const name = (topFirst: boolean) => (topFirst ? "top first" : "bottom first");
    return `Reads ${name(readsTopFirst)}, writes ${name(writesTopFirst)}`;
  } catch (error) {
    return `Error: ${error instanceof Error ? error.message : String(error)}`;
  }
};

export class CanvasTestForm extends Form {
  override getSections() {
    const { drawn, slowest, last, drawing } = getTallPageLog();
    return [
      Section(
        {
          id: "canvas_test",
          header: "Tall Pages",
          footer: "Read a chapter with tall pages, then come back here.",
        },
        [
          LabelRow("canvas_test_order", { title: "Row Order", subtitle: describeRowOrder() }),
          LabelRow("canvas_test_drawn", { title: "Pages Drawn", value: String(drawn) }),
          LabelRow("canvas_test_slowest", { title: "Slowest Page", value: `${slowest} ms` }),
          LabelRow("canvas_test_last", { title: "Last Page", subtitle: last ?? "None yet" }),
          ...(drawing
            ? [LabelRow("canvas_test_drawing", { title: "Not Finished", subtitle: drawing })]
            : []),
          ButtonRow("canvas_test_reset", {
            title: "Start Over",
            onSelect: Application.Selector(this as CanvasTestForm, "handleReset"),
          }),
        ],
      ),
    ];
  }

  async handleReset(): Promise<void> {
    setTallPageLog({ drawn: 0, slowest: 0 });
    this.reloadForm();
  }
}
