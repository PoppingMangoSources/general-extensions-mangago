/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

// Layouts saved by the previous site's version and by earlier builds, whose ids partly match.
const state: Record<string, unknown> = {
  toonkotsu_section_order: ["most-read", "recently-added", "latest", "completed", "genres"],
  toonkotsu_home_order: ["popular", "updated", "latest"],
  toonkotsu_hidden_sections: ["latest"],
};
Object.assign(globalThis, {
  Application: { getState: (key: string) => state[key], setState: () => undefined },
});

const { getHiddenSections, getSectionOrder } = await import("../../src/Toonkotsu/forms/settings");

void test("the home rows keep their order whatever an earlier version saved", () => {
  assert.deepEqual(getSectionOrder(), [
    "popular-week",
    "most-read",
    "recently-added",
    "genre",
    "fresh",
    "platform",
    "best-of",
    "latest",
    "long",
    "gems",
    "short",
    "completed",
    "popular",
    "top-rated",
    "updated",
    "most-viewed",
    "format",
    "genres",
  ]);
  assert.deepEqual(getHiddenSections(), []);
});

void test("an order saved for the current rows is kept, with new rows after it", () => {
  state.toonkotsu_home_layout = ["genres", "popular-week"];
  assert.deepEqual(getSectionOrder().slice(0, 3), ["genres", "popular-week", "most-read"]);
  delete state.toonkotsu_home_layout;
});
