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
// Selectors stay plain names so the id walk reads them; the registry finds their form again.
const selectorBases = new Map<string, Record<string, (...args: unknown[]) => unknown>>();
Object.assign(globalThis, {
  Application: {
    getState: (key: string) => state[key],
    setState: (value: unknown, key: string) => (state[key] = value),
    invalidateDiscoverSections: () => undefined,
    Selector: (base: Record<string, (...args: unknown[]) => unknown>, name: string) => {
      selectorBases.set(name, base);
      return name;
    },
    SelectorRegistry: {
      selector:
        (name: string) =>
        (...args: unknown[]) =>
          selectorBases.get(name)?.[name]?.(...args),
    },
    getDefaultUserAgent: async () => "test",
    scheduleRequest: async () => [{ status: 200, headers: {} }, new ArrayBuffer(0)],
    arrayBufferToUTF8String: () => kindPage,
  },
});

const {
  ToonkotsuSettingsForm,
  getBrowseRatings,
  getRatings,
  getGenreSpotlight,
  getPlatformSpotlight,
} = await import("../../src/Toonkotsu/forms/settings");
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

type Chip = { id: string; type: string; onSelect?: string; form?: unknown };

// A kind's page has to hold its chips: a select row there opened a second page with them.
const openKind = async (sections: unknown[], kindId: string) => {
  const row = (sections as { items: { id: string; form?: Opened }[] }[])
    .flatMap((section) => section.items)
    .find((item) => item.id === kindId);
  assert.ok(row?.form, `${kindId} opens a page`);
  row.form.formDidAppear?.();
  await settle();
  const items = (row.form.getSections() as { type: string; items: Chip[] }[]).flatMap((section) =>
    section.items.map((item) => ({ ...item, section: section.type })),
  );
  return { form: row.form, items };
};

const tap = async (chip: Chip | undefined) => {
  assert.ok(chip?.onSelect, "the chip can be tapped");
  const name = chip.onSelect;
  await selectorBases.get(name)?.[name]?.();
};

void test("a detailed kind shows its tags on its own page, and a tap reaches the search", async () => {
  const form = new ToonkotsuSearchForm({ title: "" }, tags, publishers);
  const kind = await openKind(form.getSections(), "kind_537");
  assert.deepEqual(
    kind.items.map(({ id, type, section, form: nested }) => ({ id, type, section, nested })),
    [{ id: "12", type: "labelRow", section: "flowSection", nested: undefined }],
  );
  await tap(kind.items[0]);
  assert.deepEqual(form.getSearchQueryMetadata().detailed, { "12": "included" });
  await tap((await openKind(form.getSections(), "kind_537")).items[0]);
  assert.deepEqual(form.getSearchQueryMetadata().detailed, { "12": "excluded" });
});

void test("a hidden detailed tag is chosen on its kind's page and saved", async () => {
  const settings = new ToonkotsuSettingsForm(tags, publishers, []);
  const hidden = collectForms(settings.getSections()).find((page) =>
    (page.getSections() as { id?: string }[]).some((section) => section.id === "kinds"),
  );
  assert.ok(hidden, "the hidden detailed tags page exists");
  const kind = await openKind(hidden.getSections(), "kind_537");
  assert.deepEqual(
    kind.items.map(({ id, type }) => ({ id, type })),
    [{ id: "12", type: "labelRow" }],
  );
  await tap(kind.items[0]);
  assert.deepEqual(state.toonkotsu_hidden_detailed_tags, ["12"]);
  delete state.toonkotsu_hidden_detailed_tags;
});

void test("the platform spotlight shows chips until one is chosen, the genre one rotates", () => {
  const saved = state.toonkotsu_platform_spotlight;
  const savedGenre = state.toonkotsu_genre_spotlight;
  delete state.toonkotsu_platform_spotlight;
  delete state.toonkotsu_genre_spotlight;
  assert.equal(getPlatformSpotlight(), "chips");
  assert.equal(getGenreSpotlight(), "rotate");
  state.toonkotsu_platform_spotlight = "rotate";
  assert.equal(getPlatformSpotlight(), "rotate");
  state.toonkotsu_platform_spotlight = saved;
  state.toonkotsu_genre_spotlight = savedGenre;
});

void test("settings group both adult ratings while search keeps the site ratings", async () => {
  const form = new ToonkotsuSettingsForm(tags, publishers, []);
  const picker = () => {
    const sections = form.getSections() as {
      items: {
        id: string;
        form?: {
          params: { items: { title: string }[]; value: string[]; maxItemCount: number };
        };
      }[];
    }[];
    const row = sections.flatMap(({ items }) => items).find(({ id }) => id === "content_ratings");
    assert.ok(row?.form);
    return row.form.params;
  };
  assert.deepEqual(
    picker().items.map(({ title }) => title),
    ["Safe", "Suggestive", "Adult (Erotica & Pornographic)"],
  );
  assert.equal(picker().maxItemCount, 3);
  assert.deepEqual(picker().value, ["safe", "suggestive"]);
  state.toonkotsu_shown_ratings = ["safe", "erotica"];
  assert.deepEqual(picker().value, ["safe", "adult"]);
  assert.deepEqual(getBrowseRatings(), ["safe", "erotica"]);
  await form.handleContentRatingsChange(["adult"]);
  assert.deepEqual(picker().value, ["adult"]);
  const search = new ToonkotsuSearchForm({ title: "" }, tags, publishers);
  assert.deepEqual(search.getSearchQueryMetadata().ratings, ["erotica", "pornographic"]);
  await form.handleContentRatingsChange(["safe"]);
  assert.deepEqual(getRatings(), ["safe"]);
  delete state.toonkotsu_shown_ratings;
});

void test("search and browsed rows follow Content Ratings until Adult Titles says otherwise", () => {
  state.toonkotsu_shown_ratings = ["safe", "erotica"];
  assert.deepEqual(getBrowseRatings(), ["safe", "erotica"]);
  state.toonkotsu_browse_adult = "pornographic";
  assert.deepEqual(getBrowseRatings(), ["safe", "suggestive", "erotica", "pornographic"]);
  state.toonkotsu_browse_adult = "none";
  assert.deepEqual(getBrowseRatings(), ["safe", "suggestive"]);
  const form = new ToonkotsuSearchForm({ title: "" }, tags, publishers);
  assert.deepEqual(form.getSearchQueryMetadata().ratings, ["safe", "suggestive"]);
  delete state.toonkotsu_browse_adult;
  delete state.toonkotsu_shown_ratings;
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
