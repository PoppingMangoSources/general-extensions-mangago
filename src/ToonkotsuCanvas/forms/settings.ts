/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  closureSelector,
  EditSection,
  Form,
  LabelRow,
  MenuRow,
  NavigationRow,
  Section,
  SelectRow,
  SelectSection,
  ToggleRow,
  type FormSectionElement,
  type Tag,
} from "@paperback/types";

import {
  BROWSE_ADULT_OPTIONS,
  BROWSE_RATING_LADDER,
  CHIPS,
  CONTENT_RATING_OPTIONS,
  COVER_EDITION_OPTIONS,
  DEFAULT_CONTENT_RATINGS,
  DETAILED_TAG_KINDS,
  GENRE_CHOICES,
  PLATFORMS,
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
import { fromId, showsRated, toId } from "../parsers";
import { CanvasTestForm } from "./canvas";

const stored = <T>(key: string, fallback: T): T =>
  (Application.getState(key) as T | undefined) ?? fallback;

const save = (key: string, value: unknown) => {
  Application.setState(value, key);
  Application.invalidateDiscoverSections();
};

// A saved name the site no longer lists stays selectable, so it can be cleared.
const nameItems = (names: string[], saved: string[]): Tag[] =>
  [...new Set([...names, ...saved])].map((name) => ({ id: toId(name), title: name }));

export const getRatings = (): string[] => {
  const saved = stored<string[]>(STATE_KEYS.CONTENT_RATINGS, DEFAULT_CONTENT_RATINGS);
  const ratings = CONTENT_RATING_OPTIONS.map(({ id }) => id).filter((id) => saved.includes(id));
  return ratings.length ? ratings : DEFAULT_CONTENT_RATINGS;
};

export const getTypes = (): string[] => {
  const types = stored<string[]>(STATE_KEYS.TYPES, []).filter((id) =>
    TYPE_OPTIONS.some((option) => option.id === id),
  );
  return types.length ? types : TYPE_OPTIONS.map(({ id }) => id);
};

// The ratings search and the browsed rows ask the site for.
export const getBrowseRatings = (): string[] =>
  BROWSE_RATING_LADDER[stored(STATE_KEYS.BROWSE_ADULT, "same")] ?? getRatings();

export const getShowSpoilers = () => stored(STATE_KEYS.SHOW_SPOILERS, false);
export const getDeduplicateChapters = () => stored(STATE_KEYS.DEDUPLICATE_CHAPTERS, false);
export const getHiddenUploads = () => stored(STATE_KEYS.HIDDEN_UPLOADS, false);
export const getHiddenTags = () => stored<string[]>(STATE_KEYS.HIDDEN_TAGS, []);
export const getHiddenDetailedTags = () => stored<string[]>(STATE_KEYS.HIDDEN_DETAILED_TAGS, []);
export const getHiddenPublishers = () => stored<string[]>(STATE_KEYS.HIDDEN_PUBLISHERS, []);
export const getHiddenGroups = () => stored<string[]>(STATE_KEYS.HIDDEN_GROUPS, []);
// Spotlights are saved as row ids; the previous version saved the bare name.
export const getGenreSpotlight = () => fromId(stored(STATE_KEYS.GENRE_SPOTLIGHT, ROTATE));
export const getPlatformSpotlight = () => fromId(stored(STATE_KEYS.PLATFORM_SPOTLIGHT, CHIPS));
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
    tags: new Set(getHiddenTags().map((id) => fromId(id).toLowerCase())),
    detailed: getHiddenDetailedTags(),
    publishers: new Set(getHiddenPublishers()),
  };
};

class HomeSectionsForm extends Form {
  private order = getSectionOrder();

  override getSections() {
    const hidden = getHiddenSections();
    return [
      Section({ id: "visible_sections", footer: "Include or exclude sections from Discover." }, [
        SelectRow("visible_sections", {
          title: "Show Sections",
          layout: "list",
          value: this.order.filter((id) => !hidden.includes(id)),
          items: this.order.map((id) => ({ id, title: SECTION_DEFINITIONS[id].title })),
          minItemCount: 0,
          maxItemCount: this.order.length,
          onValueChange: Application.Selector(this as HomeSectionsForm, "handleVisibleChange"),
        }),
      ]),
      EditSection("section_order", {
        id: "section_order",
        header: "Section Order",
        footer: "Drag to reorder the Discover sections.",
        items: this.order.map((id) => LabelRow(id, { title: SECTION_DEFINITIONS[id].title })),
        allowReorder: true,
        onReorder: Application.Selector(this as HomeSectionsForm, "handleReorder"),
      }),
    ];
  }

  async handleVisibleChange(value: string[]): Promise<void> {
    save(
      STATE_KEYS.HIDDEN_SECTIONS,
      SECTION_IDS.filter((id) => !value.includes(id)),
    );
  }

  async handleReorder(sourceIndex: number, destinationIndex: number): Promise<void> {
    const order = [...this.order];
    const [moved] = order.splice(sourceIndex, 1);
    if (!moved) return;
    order.splice(destinationIndex, 0, moved);
    this.order = order;
    save(STATE_KEYS.SECTION_ORDER, order);
    this.reloadForm();
  }
}

// No endpoint lists a kind's tags, so its page is read when the list is opened.
export class DetailedKindForm extends Form {
  private tags?: DetailedTag[];
  private error?: string;
  private readonly kind: (typeof DETAILED_TAG_KINDS)[number];
  private readonly section: (items: Tag[]) => FormSectionElement<unknown>;

  // The chips sit on this page itself; a select row here would open a second page holding them.
  constructor(
    kind: (typeof DETAILED_TAG_KINDS)[number],
    section: (items: Tag[]) => FormSectionElement<unknown>,
  ) {
    super();
    this.kind = kind;
    this.section = section;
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
    return [
      this.tags
        ? this.section(this.tags.map(({ id, title }) => ({ id, title })))
        : Section(String(this.kind.id), [
            LabelRow("loading", { title: this.error ?? "Loading the tags…" }),
          ]),
    ];
  }
}

// Each list replaces only its own ids in the shared saved list.
const replaceSubset = (key: string, items: Tag[], selected: string[]) => {
  const ids = new Set(items.map(({ id }) => id));
  save(key, [...stored<string[]>(key, []).filter((id) => !ids.has(id)), ...selected]);
};

// Rows built from the site's lists, so each needs its own handler.
const blockedRow = (form: Form, id: string, title: string, key: string, items: Tag[]) =>
  SelectRow(id, {
    title,
    layout: "list",
    value: stored<string[]>(key, []).filter((saved) => items.some((item) => item.id === saved)),
    items,
    minItemCount: 0,
    maxItemCount: Math.max(1, items.length),
    onValueChange: closureSelector(form, id, async (value: string[]) =>
      replaceSubset(key, items, value),
    ),
  });

class BlockedTagsForm extends Form {
  private readonly tags: SiteTag[];

  constructor(tags: SiteTag[]) {
    super();
    this.tags = tags;
  }

  override getSections() {
    return [
      Section(
        "groups",
        TAG_GROUPS.map(({ id, title }) =>
          blockedRow(
            this,
            `hidden_${id}`,
            title,
            STATE_KEYS.HIDDEN_TAGS,
            this.tags
              .filter((tag) => tag.group === id)
              .map(({ name }) => ({ id: toId(name), title: name })),
          ),
        ),
      ),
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
        DETAILED_TAG_KINDS.map((kind) => {
          const form: DetailedKindForm = new DetailedKindForm(kind, (items) => {
            const id = `detailed_${kind.id}`;
            const key = STATE_KEYS.HIDDEN_DETAILED_TAGS;
            // The section edits this array in place before calling the handler.
            const value = stored<string[]>(key, []).filter((saved) =>
              items.some((item) => item.id === saved),
            );
            return SelectSection(form, {
              id,
              layout: "flow",
              footer: "Titles with any selected tag are left out of Discover and search.",
              value,
              items,
              minItemCount: 0,
              maxItemCount: Math.max(2, items.length),
              onValueChange: closureSelector(form, id, async () =>
                replaceSubset(key, items, value),
              ),
            });
          });
          return NavigationRow(`kind_${kind.id}`, { title: kind.title, form });
        }),
      ),
    ];
  }
}

const spotlightRow = (
  form: ToonkotsuSettingsForm,
  id: string,
  title: string,
  choice: string,
  choices: [string, string][],
  handler: "handleGenreSpotlight" | "handlePlatformSpotlight",
  fallback: string,
) => {
  const items: Tag[] = [
    { id: ROTATE, title: "Rotate Daily" },
    { id: CHIPS, title: "Show as Chips" },
    ...choices.map(([label, name]) => ({ id: toId(name), title: label })),
  ];
  const value = toId(choice);
  return SelectRow(id, {
    title,
    layout: "list",
    value: [items.some((item) => item.id === value) ? value : fallback],
    items,
    minItemCount: 1,
    maxItemCount: 1,
    onValueChange: Application.Selector(form, handler),
  });
};

export class ToonkotsuSettingsForm extends Form {
  private readonly tags: SiteTag[];
  private readonly publishers: string[];
  private readonly groups: string[];

  constructor(tags: SiteTag[], publishers: string[], groups: string[]) {
    super();
    this.tags = tags;
    this.publishers = publishers;
    this.groups = groups;
  }

  override getSections() {
    const publishers = nameItems(this.publishers, getHiddenPublishers());
    const groups = nameItems(this.groups, getHiddenGroups());
    const ratings = getRatings();
    return [
      Section("canvas_test", [
        NavigationRow("canvas_test", { title: "Native Canvas Test", form: new CanvasTestForm() }),
      ]),
      Section(
        {
          id: "content",
          header: "Content",
          footer: "A search's own ratings and types override these for that search.",
        },
        [
          SelectRow("content_ratings", {
            title: "Content Ratings",
            layout: "flow",
            value: [
              ...new Set(
                ratings.map((id) => (id === "erotica" || id === "pornographic" ? "adult" : id)),
              ),
            ],
            items: SETTINGS_RATING_OPTIONS,
            minItemCount: 1,
            maxItemCount: SETTINGS_RATING_OPTIONS.length,
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleContentRatingsChange",
            ),
          }),
          SelectRow("types", {
            title: "Types",
            layout: "flow",
            value: getTypes(),
            items: TYPE_OPTIONS,
            minItemCount: 1,
            maxItemCount: TYPE_OPTIONS.length,
            onValueChange: Application.Selector(this as ToonkotsuSettingsForm, "handleTypesChange"),
          }),
        ],
      ),
      Section(
        {
          id: "browse",
          header: "Browse Rows and Search",
          footer:
            "What search and the rows the site browses show, which can tell erotica from pornographic. Most Popular This Week, Recently Added, Latest Titles and the Most Popular, Most Read, Top Rated and Most Viewed chips mark a title only as adult, so they always follow Content Ratings above.",
        },
        [
          MenuRow("browse_adult", {
            title: "Adult Titles",
            value: stored(STATE_KEYS.BROWSE_ADULT, "same"),
            items: BROWSE_ADULT_OPTIONS,
            onSelect: Application.Selector(this as ToonkotsuSettingsForm, "handleBrowseAdult"),
          }),
        ],
      ),
      Section({ id: "display", header: "Titles and Covers" }, [
        MenuRow("title_language", {
          title: "Titles",
          value: stored(STATE_KEYS.TITLE_LANGUAGE, "english"),
          items: TITLE_LANGUAGE_OPTIONS,
          onSelect: Application.Selector(this as ToonkotsuSettingsForm, "handleTitleLanguage"),
        }),
        MenuRow("cover_edition", {
          title: "Covers",
          value: stored(STATE_KEYS.COVER_EDITION, "english"),
          items: COVER_EDITION_OPTIONS,
          onSelect: Application.Selector(this as ToonkotsuSettingsForm, "handleCoverEdition"),
        }),
      ]),
      Section(
        {
          id: "title_pages",
          header: "Title Pages",
          footer:
            "Deduplicate Chapters keeps the upload the site lists first for each chapter, or another group's when that one is blocked. Hidden Uploads adds the other uploads the site keeps for a chapter but leaves out of its list; their group is unknown, and some are no longer stored and will not open.",
        },
        [
          ToggleRow("show_spoilers", {
            title: "Show Spoiler Tags",
            value: getShowSpoilers(),
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleShowSpoilers",
            ),
          }),
          ToggleRow("deduplicate_chapters", {
            title: "Deduplicate Chapters",
            value: getDeduplicateChapters(),
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleDeduplicateChapters",
            ),
          }),
          ToggleRow("hidden_uploads", {
            title: "Hidden Uploads",
            value: getHiddenUploads(),
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleHiddenUploads",
            ),
          }),
        ],
      ),
      Section(
        {
          id: "blocked",
          header: "Blocked",
          footer:
            "Blocked tags and publishers are left out unless a search asks for them. A chapter is hidden when every group credited with it is blocked.",
        },
        [
          NavigationRow("blocked_tags", {
            title: "Blocked Tags",
            form: new BlockedTagsForm(this.tags),
          }),
          NavigationRow("blocked_detailed_tags", {
            title: "Blocked Detailed Tags",
            form: new BlockedDetailedTagsForm(),
          }),
          SelectRow("hidden_publishers", {
            title: "Blocked Publishers",
            layout: "list",
            value: getHiddenPublishers().map(toId),
            items: publishers,
            minItemCount: 0,
            maxItemCount: Math.max(1, publishers.length),
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleHiddenPublishers",
            ),
          }),
          SelectRow("hidden_groups", {
            title: "Blocked Scanlation Groups",
            layout: "list",
            value: getHiddenGroups().map(toId),
            items: groups,
            minItemCount: 0,
            maxItemCount: Math.max(1, groups.length),
            onValueChange: Application.Selector(
              this as ToonkotsuSettingsForm,
              "handleHiddenGroups",
            ),
          }),
        ],
      ),
      Section(
        {
          id: "home",
          header: "Home",
          footer: "A spotlight shows one genre or platform a day, a chosen one, or all as chips.",
        },
        [
          spotlightRow(
            this,
            "genre_spotlight",
            "Genre Spotlight",
            getGenreSpotlight(),
            GENRE_CHOICES.map((genre) => [genre, genre]),
            "handleGenreSpotlight",
            ROTATE,
          ),
          spotlightRow(
            this,
            "platform_spotlight",
            "Platform Spotlight",
            getPlatformSpotlight(),
            PLATFORMS,
            "handlePlatformSpotlight",
            CHIPS,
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

  async handleContentRatingsChange(value: string[]): Promise<void> {
    save(
      STATE_KEYS.CONTENT_RATINGS,
      value.flatMap((id) => (id === "adult" ? ["erotica", "pornographic"] : [id])),
    );
  }

  async handleTypesChange(value: string[]): Promise<void> {
    save(STATE_KEYS.TYPES, value);
  }

  async handleTitleLanguage(value: string): Promise<void> {
    save(STATE_KEYS.TITLE_LANGUAGE, value);
    this.reloadForm();
  }

  async handleCoverEdition(value: string): Promise<void> {
    save(STATE_KEYS.COVER_EDITION, value);
    this.reloadForm();
  }

  async handleShowSpoilers(value: boolean): Promise<void> {
    Application.setState(value, STATE_KEYS.SHOW_SPOILERS);
  }

  async handleDeduplicateChapters(value: boolean): Promise<void> {
    Application.setState(value, STATE_KEYS.DEDUPLICATE_CHAPTERS);
  }

  async handleHiddenUploads(value: boolean): Promise<void> {
    Application.setState(value, STATE_KEYS.HIDDEN_UPLOADS);
  }

  async handleBrowseAdult(value: string): Promise<void> {
    save(STATE_KEYS.BROWSE_ADULT, value);
    Application.invalidateDiscoverSections();
    this.reloadForm();
  }

  async handleHiddenPublishers(value: string[]): Promise<void> {
    save(STATE_KEYS.HIDDEN_PUBLISHERS, value.map(fromId));
  }

  async handleHiddenGroups(value: string[]): Promise<void> {
    Application.setState(value.map(fromId), STATE_KEYS.HIDDEN_GROUPS);
  }

  async handleGenreSpotlight(value: string[]): Promise<void> {
    save(STATE_KEYS.GENRE_SPOTLIGHT, value[0] ?? ROTATE);
  }

  async handlePlatformSpotlight(value: string[]): Promise<void> {
    save(STATE_KEYS.PLATFORM_SPOTLIGHT, value[0] ?? CHIPS);
  }
}
