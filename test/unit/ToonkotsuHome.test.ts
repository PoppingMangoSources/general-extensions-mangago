/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

// A layout the previous site's version saved, whose ids partly match the new sections.
const state: Record<string, unknown> = {
  toonkotsu_section_order: ["most-read", "recently-added", "latest", "completed", "genres"],
  toonkotsu_hidden_sections: ["latest"],
};
Object.assign(globalThis, {
  Application: { getState: (key: string) => state[key], setState: () => undefined },
});

const { getHiddenSections, getSectionOrder } = await import("../../src/Toonkotsu/forms/settings");

void test("the home rows keep their order whatever the previous site's version saved", () => {
  assert.deepEqual(getSectionOrder(), [
    "popular-week",
    "popular",
    "recently-added",
    "genre",
    "platform",
    "fresh",
    "latest",
    "long",
    "gems",
    "updated",
    "short",
    "completed",
    "most-read",
    "top-rated",
    "most-viewed",
    "best-of",
    "format",
    "genres",
  ]);
  assert.deepEqual(getHiddenSections(), []);
});

void test("an order saved for the new rows is kept, with new rows after it", () => {
  state.toonkotsu_home_order = ["genres", "popular-week"];
  assert.deepEqual(getSectionOrder().slice(0, 3), ["genres", "popular-week", "popular"]);
  delete state.toonkotsu_home_order;
});
