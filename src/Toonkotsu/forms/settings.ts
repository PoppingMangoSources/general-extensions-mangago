/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  closureSelector,
  EditSection,
  Form,
  InputRow,
  LabelRow,
  MenuRow,
  NavigationRow,
  Section,
  SelectRow,
  ToggleRow,
  type Tag,
} from "@paperback/types";

import {
  BROWSE_REACH_OPTIONS,
  CHIPS,
  CONTENT_RATING_OPTIONS,
  COVER_EDITION_OPTIONS,
  DEFAULT_CONTENT_RATINGS,
  DETAILED_TAG_KINDS,
  GENRE_CHOICES,
  PLATFORMS,
  RATING_LADDER,
  ROTATE,
  SECTION_DEFINITIONS,
  SECTION_IDS,
  SETTINGS_RATING_OPTIONS,
  STATE_KEYS,
  TAG_GROUPS,
  TITLE_LANGUAGE_OPTIONS,
  TYPE_OPTIONS,
  type DetailedTag,
  type SectionId,
  type Settings,
  type SiteTag,
} from "../models";
import { fetchDetailedTags } from "../network";
import { fromTagId, showsRated, toTagId } from "../parsers";

const stored = <T>(key: string, fallback: T): T =>
  (Application.getState(key) as T | undefined) ?? fallback;

const save = (key: string, value: unknown) => {
  Application.setState(value, key);
  Application.invalidateDiscoverSections();
};

// The previous site saved the two adult ratings apart; cards only flag them together.
export const getSettingsRatings = (): string[] => {
  const ratings = stored<string[]>(STATE_KEYS.CONTENT_RATINGS, DEFAULT_CONTENT_RATINGS).map(
    (rating) => (rating === "erotica" || rating === "pornographic" ? "adult" : rating),
  );
  const valid = [...new Set(ratings)].filter((id) =>
    SETTINGS_RATING_OPTIONS.some((option) => option.id === id),
  );
  return valid.length ? valid : DEFAULT_CONTENT_RATINGS;
};

export const getRatings = (): string[] => {
  const chosen = getSettingsRatings();
  return CONTENT_RATING_OPTIONS.map(({ id }) => id).filter(
    (id) =>
      chosen.includes(id) || (chosen.includes("adult") && id !== "safe" && id !== "suggestive"),
  );
};

const getBrowseReach = () => stored(STATE_KEYS.BROWSE_REACH, "same");

export const getBrowseRatings = (): string[] => RATING_LADDER[getBrowseReach()] ?? getRatings();

export const getTypes = (): string[] => {
  const types = stored<string[]>(STATE_KEYS.TYPES, []).filter((id) =>
    TYPE_OPTIONS.some((option) => option.id === id),
  );
  return types.length ? types : TYPE_OPTIONS.map(({ id }) => id);
};

export const getShowSpoilers = () => stored(STATE_KEYS.SHOW_SPOILERS, false);
export const getDeduplicateChapters = () => stored(STATE_KEYS.DEDUPLICATE_CHAPTERS, false);
export const getHiddenTags = () => stored<string[]>(STATE_KEYS.HIDDEN_TAGS, []);
export const getHiddenDetailedTags = () => stored<string[]>(STATE_KEYS.HIDDEN_DETAILED_TAGS, []);
export const getHiddenPublishers = () => stored<string[]>(STATE_KEYS.HIDDEN_PUBLISHERS, []);
export const getHiddenGroups = () => stored<string[]>(STATE_KEYS.HIDDEN_GROUPS, []);
export const getGenreSpotlight = () => stored(STATE_KEYS.GENRE_SPOTLIGHT, ROTATE);
export const getPlatformSpotlight = () => stored(STATE_KEYS.PLATFORM_SPOTLIGHT, ROTATE);
export const getHiddenSections = () => stored<SectionId[]>(STATE_KEYS.HIDDEN_SECTIONS, []);

export const getSectionOrder = (): SectionId[] => {
  const order = [
    ...new Set(
      stored<SectionId[]>(STATE_KEYS.SECTION_ORDER, []).filter((id) => SECTION_IDS.includes(id)),
    ),
  ];
  return [...order, ...SECTION_IDS.filter((id) => !order.includes(id))];
};

export const getSettings = (): Settings => {
  const types = getTypes();
  return {
    ratings: getRatings(),
    browse: getBrowseRatings(),
    origins: TYPE_OPTIONS.filter(({ id }) => types.includes(id)).map(({ origin }) => origin),
    native: stored<string>(STATE_KEYS.TITLE_LANGUAGE, "english") === "native",
    original: stored<string>(STATE_KEYS.COVER_EDITION, "english") === "original",
    tags: new Set(getHiddenTags().map((id) => fromTagId(id).toLowerCase())),
    detailed: getHiddenDetailedTags(),
    publishers: new Set(getHiddenPublishers()),
  };
};

class HomeSectionsForm extends Form {
  private order = getSectionOrder();
  private hidden = new Set(getHiddenSections());

  override getSections() {
    return [
      Section(
        { id: "visible_sections", header: "Show Sections" },
        this.order.map((id) =>
          ToggleRow(`show_${id}`, {
            title: SECTION_DEFINITIONS[id].title,
            value: !this.hidden.has(id),
            onValueChange: closureSelector(this, `show_${id}`, async (value: boolean) => {
              if (value) this.hidden.delete(id);
              else this.hidden.add(id);
              save(STATE_KEYS.HIDDEN_SECTIONS, [...this.hidden]);
            }),
          }),
        ),
      ),
      EditSection("section_order", {
        id: "section_order",
        header: "Section Order",
        footer: "Drag to reorder the Discover sections.",
        items: this.order.map((id) => LabelRow(id, { title: SECTION_DEFINITIONS[id].title })),
        allowReorder: true,
        onReorder: closureSelector(
          this,
          "reorder_sections",
          async (sourceIndex: number, destinationIndex: number) => {
            const order = [...this.order];
            const [moved] = order.splice(sourceIndex, 1);
            if (!moved) return;
            order.splice(destinationIndex, 0, moved);
            this.order = order;
            save(STATE_KEYS.SECTION_ORDER, order);
            this.reloadForm();
          },
        ),
      }),
    ];
  }
}

// Each tag group replaces only its own tags in the shared list.
const replaceSubset = (key: string, ids: Set<string>, selected: string[]) =>
  save(key, [...stored<string[]>(key, []).filter((id) => !ids.has(id)), ...selected]);

class BlockedTagsForm extends Form {
  private readonly tags: SiteTag[];

  constructor(tags: SiteTag[]) {
    super();
    this.tags = tags;
  }

  override getSections() {
    const hidden = getHiddenTags();
    return TAG_GROUPS.map(({ id, title }) => {
      const items = this.tags
        .filter((tag) => tag.group === id)
        .map(({ name }) => ({ id: toTagId(name), title: name }));
      const ids = new Set(items.map((item) => item.id));
      return Section(id, [
        SelectRow(`hidden_${id}`, {
          title,
          layout: "list",
          value: hidden.filter((tag) => ids.has(tag)),
          items,
          minItemCount: 0,
          maxItemCount: items.length,
          onValueChange: closureSelector(this, `hidden_${id}`, async (value: string[]) =>
            replaceSubset(STATE_KEYS.HIDDEN_TAGS, ids, value),
          ),
        }),
      ]);
    });
  }
}

// No endpoint lists a kind's tags, so its page is read when the list is opened.
class DetailedKindForm extends Form {
  private tags?: DetailedTag[];
  private error?: string;

  private readonly kind: (typeof DETAILED_TAG_KINDS)[number];

  constructor(kind: (typeof DETAILED_TAG_KINDS)[number]) {
    super();
    this.kind = kind;
  }

  override formDidAppear() {
    if (this.tags) return;
    fetchDetailedTags(this.kind).then(
      (tags) => {
        this.tags = tags.filter((tag) => showsRated(tag.rated, getRatings()));
        this.reloadForm();
      },
      (error: unknown) => {
        this.error = error instanceof Error ? error.message : String(error);
        this.reloadForm();
      },
    );
  }

  override getSections() {
    if (!this.tags) {
      return [
        Section("loading", [LabelRow("loading", { title: this.error ?? "Loading the tags…" })]),
      ];
    }
    const items: Tag[] = this.tags.map(({ id, title }) => ({ id, title }));
    const ids = new Set(items.map((item) => item.id));
    return [
      Section(String(this.kind.id), [
        SelectRow(`detailed_${this.kind.id}`, {
          title: this.kind.title,
          layout: "list",
          value: getHiddenDetailedTags().filter((id) => ids.has(id)),
          items,
          minItemCount: 0,
          maxItemCount: items.length,
          onValueChange: closureSelector(
            this,
            `detailed_${this.kind.id}`,
            async (value: string[]) => replaceSubset(STATE_KEYS.HIDDEN_DETAILED_TAGS, ids, value),
          ),
        }),
      ]),
    ];
  }
}

class BlockedDetailedTagsForm extends Form {
  override getSections() {
    return [
      Section(
        {
          id: "kinds",
          footer:
            "The site's detailed tags, by kind. Titles with any of these are left out of Discover and search.",
        },
        DETAILED_TAG_KINDS.map((kind) =>
          NavigationRow(`kind_${kind.id}`, { title: kind.title, form: new DetailedKindForm(kind) }),
        ),
      ),
    ];
  }
}

const menuRow = (form: Form, id: string, title: string, key: string, value: string, items: Tag[]) =>
  MenuRow(id, {
    title,
    value,
    items,
    onSelect: closureSelector(form, id, async (selected: string) => {
      save(key, selected);
      form.reloadForm();
    }),
  });

export class ToonkotsuSettingsForm extends Form {
  private readonly tags: SiteTag[];
  private readonly publishers: string[];

  constructor(tags: SiteTag[], publishers: string[]) {
    super();
    this.tags = tags;
    this.publishers = publishers;
  }

  override getSections() {
    return [
      Section(
        {
          id: "content",
          header: "Content",
          footer:
            "Browse Rows and Search sets what the site's catalogue is asked for; a search's own filters override it.",
        },
        [
          SelectRow("content_ratings", {
            title: "Content Ratings",
            layout: "flow",
            value: getSettingsRatings(),
            items: SETTINGS_RATING_OPTIONS,
            minItemCount: 1,
            maxItemCount: SETTINGS_RATING_OPTIONS.length,
            onValueChange: closureSelector(this, "content_ratings", async (value: string[]) => {
              save(STATE_KEYS.CONTENT_RATINGS, value);
              this.reloadForm();
            }),
          }),
          menuRow(
            this,
            "browse_reach",
            "Browse Rows and Search",
            STATE_KEYS.BROWSE_REACH,
            getBrowseReach(),
            BROWSE_REACH_OPTIONS,
          ),
          SelectRow("types", {
            title: "Types",
            layout: "flow",
            value: getTypes(),
            items: TYPE_OPTIONS,
            minItemCount: 1,
            maxItemCount: TYPE_OPTIONS.length,
            onValueChange: closureSelector(this, "types", async (value: string[]) => {
              save(STATE_KEYS.TYPES, value);
              this.reloadForm();
            }),
          }),
        ],
      ),
      Section({ id: "display", header: "Titles and Covers" }, [
        menuRow(
          this,
          "title_language",
          "Titles",
          STATE_KEYS.TITLE_LANGUAGE,
          stored(STATE_KEYS.TITLE_LANGUAGE, "english"),
          TITLE_LANGUAGE_OPTIONS,
        ),
        menuRow(
          this,
          "cover_edition",
          "Covers",
          STATE_KEYS.COVER_EDITION,
          stored(STATE_KEYS.COVER_EDITION, "english"),
          COVER_EDITION_OPTIONS,
        ),
      ]),
      Section(
        {
          id: "title_pages",
          header: "Title Pages",
          footer: "Deduplicating keeps the site's first upload of each chapter.",
        },
        [
          ToggleRow("show_spoilers", {
            title: "Show Spoiler Tags",
            value: getShowSpoilers(),
            onValueChange: closureSelector(this, "show_spoilers", async (value: boolean) =>
              Application.setState(value, STATE_KEYS.SHOW_SPOILERS),
            ),
          }),
          ToggleRow("deduplicate_chapters", {
            title: "Deduplicate Chapters",
            value: getDeduplicateChapters(),
            onValueChange: closureSelector(this, "deduplicate_chapters", async (value: boolean) =>
              Application.setState(value, STATE_KEYS.DEDUPLICATE_CHAPTERS),
            ),
          }),
        ],
      ),
      Section(
        {
          id: "blocked",
          header: "Blocked and Hidden",
          footer:
            "Blocked tags and publishers are left out unless a search asks for them. A chapter is hidden when every group credited with it is blocked; separate group names with commas.",
        },
        [
          NavigationRow("blocked_tags", {
            title: "Block a Tag",
            form: new BlockedTagsForm(this.tags),
          }),
          NavigationRow("blocked_detailed_tags", {
            title: "Block a Detailed Tag",
            form: new BlockedDetailedTagsForm(),
          }),
          SelectRow("hidden_publishers", {
            title: "Blocked Publishers",
            layout: "list",
            value: getHiddenPublishers(),
            items: this.publishers.map((name) => ({ id: name, title: name })),
            minItemCount: 0,
            maxItemCount: this.publishers.length,
            onValueChange: closureSelector(this, "hidden_publishers", async (value: string[]) =>
              save(STATE_KEYS.HIDDEN_PUBLISHERS, value),
            ),
          }),
          InputRow("hidden_groups", {
            title: "Blocked Scanlation Groups",
            value: getHiddenGroups().join(", "),
            onValueChange: closureSelector(this, "hidden_groups", async (value: string) =>
              Application.setState(
                value
                  .split(",")
                  .map((name) => name.trim())
                  .filter(Boolean),
                STATE_KEYS.HIDDEN_GROUPS,
              ),
            ),
          }),
        ],
      ),
      Section(
        {
          id: "home",
          header: "Home",
          footer:
            "A spotlight shows one genre or platform a day, a chosen one, or all of them as chips.",
        },
        [
          menuRow(
            this,
            "genre_spotlight",
            "Genre Spotlight",
            STATE_KEYS.GENRE_SPOTLIGHT,
            getGenreSpotlight(),
            [
              { id: ROTATE, title: "Rotate Daily" },
              { id: CHIPS, title: "Show as Chips" },
              ...GENRE_CHOICES.map((name) => ({ id: name, title: name })),
            ],
          ),
          menuRow(
            this,
            "platform_spotlight",
            "Platform Spotlight",
            STATE_KEYS.PLATFORM_SPOTLIGHT,
            getPlatformSpotlight(),
            [
              { id: ROTATE, title: "Rotate Daily" },
              { id: CHIPS, title: "Show as Chips" },
              ...PLATFORMS.map(([title, publisher]) => ({ id: publisher, title })),
            ],
          ),
          NavigationRow("home_sections", {
            title: "Home Sections",
            subtitle: "Choose and reorder the Discover sections",
            form: new HomeSectionsForm(),
          }),
        ],
      ),
    ];
  }
}
