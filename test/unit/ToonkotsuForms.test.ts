/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import assert from "node:assert/strict";
import test from "node:test";

import { unsafeIds } from "./helpers/ids";

// What the previous version saved: bare names, which the app refuses as ids.
const state: Record<string, unknown> = {
  toonkotsu_content_ratings: ["safe", "adult"],
  toonkotsu_genre_spotlight: "Award Winning",
  toonkotsu_platform_spotlight: "Seven Seas Entertainment",
  toonkotsu_hidden_publishers: ["〇〇 Scans"],
  toonkotsu_hidden_groups: ["Team ✦ Night"],
};
const kindPage =
  '<a data-baka-link="12" data-rated="0"><span class="tag-name">Rock &amp; Roll</span></a>';
Object.assign(globalThis, {
  Application: {
    getState: (key: string) => state[key],
    setState: (value: unknown, key: string) => (state[key] = value),
    invalidateDiscoverSections: () => undefined,
    Selector: (_base: object, name: string) => name,
    getDefaultUserAgent: async () => "test",
    scheduleRequest: async () => [{ status: 200, headers: {} }, new ArrayBuffer(0)],
    arrayBufferToUTF8String: () => kindPage,
  },
});

const { ToonkotsuSettingsForm, getRatings, getGenreSpotlight } =
  await import("../../src/Toonkotsu/forms/settings");
const { ToonkotsuSearchForm } = await import("../../src/Toonkotsu/forms/search");

const tags = [
  { id: "1", name: "Award Winning", group: "genre" },
  { id: "2", name: "Boys' Love", group: "genre" },
  { id: "3", name: "4-Koma", group: "format" },
];
const publishers = ["〇〇 Scans", "Seven Seas Entertainment", "Viz Media"];

const settle = () => new Promise((resolve) => setImmediate(resolve));

// The detailed tag lists load when opened, so open each before walking.
const openAll = async (sections: unknown[]) => {
  for (const form of collectForms(sections)) form.formDidAppear?.();
  await settle();
};

type Opened = { formDidAppear?(): void; getSections(): unknown[] };

const collectForms = (sections: unknown[], seen = new Set<Opened>()): Opened[] => {
  for (const section of sections as { items?: { form?: Opened }[] }[]) {
    for (const row of section.items ?? []) {
      if (row.form && !seen.has(row.form)) {
        seen.add(row.form);
        collectForms(row.form.getSections(), seen);
      }
    }
  }
  return [...seen];
};

void test("every settings id is one the app accepts, with names saved by the previous version", async () => {
  const form = new ToonkotsuSettingsForm(tags, publishers, ["Team ✦ Night", "Asura"]);
  await openAll(form.getSections());
  assert.deepEqual(unsafeIds(form.getSections()), []);
});

void test("every search id is one the app accepts, with a chip's tag and publisher", async () => {
  const form = new ToonkotsuSearchForm(
    {
      title: "",
      metadata: {
        tags: { "Award%20Winning": "included", "Boys%27%20Love": "excluded" },
        publisher: "〇〇 Scans",
        sort: "follows",
      },
    },
    tags,
    publishers,
  );
  await openAll(form.getSections());
  assert.deepEqual(unsafeIds(form.getSections()), []);
});

void test("earlier ratings reset to Safe and Suggestive, a bare spotlight still reads", () => {
  assert.deepEqual(getRatings(), ["safe", "suggestive"]);
  state.toonkotsu_shown_ratings = ["safe", "pornographic", "adult"];
  assert.deepEqual(getRatings(), ["safe", "pornographic"]);
  delete state.toonkotsu_shown_ratings;
  assert.equal(getGenreSpotlight(), "Award Winning");
});

void test("an edited search keeps a chip's sort and leaves defaults out", () => {
  const form = new ToonkotsuSearchForm(
    { title: "", metadata: { list: "top:rated", sort: "rating", year: "2024" } },
    tags,
    publishers,
  );
  assert.deepEqual(form.getSearchQueryMetadata(), {
    ratings: ["safe", "suggestive"],
    types: ["manga", "manhwa", "manhua", "oel"],
    year: "2024",
    sort: "rating",
  });
});
