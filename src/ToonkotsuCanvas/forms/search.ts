/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  AdvancedSearchForm,
  closureSelector,
  type Form,
  InputRow,
  NavigationRow,
  Section,
  SelectRow,
  SelectSection,
  ToggleRow,
  TriStateSelectRow,
  TriStateSelectSection,
  type SearchQuery,
  type Tag,
} from "@paperback/types";

import {
  ADDED_OPTIONS,
  CHAPTER_COUNT_OPTIONS,
  CONTENT_RATING_OPTIONS,
  DEMOGRAPHIC_OPTIONS,
  DETAILED_TAG_KINDS,
  LETTER_OPTIONS,
  SCORE_OPTIONS,
  STATUS_OPTIONS,
  TAG_GROUPS,
  TAG_MODE_OPTIONS,
  TYPE_OPTIONS,
  UPDATED_OPTIONS,
  WEIGHT_OPTIONS,
  type SearchMetadata,
  type SiteTag,
  type TriState,
} from "../models";
import { fromId, toId } from "../parsers";
import { DetailedKindForm, getBrowseRatings, getTypes } from "./settings";

const TRI_STATE_FOOTER = "Tap once to include, twice to exclude.";

const first = (value: string[]) => value[0] ?? "";

const pick = (all: TriState, items: Tag[]): TriState =>
  Object.fromEntries(Object.entries(all).filter(([tag]) => items.some((item) => item.id === tag)));

// Each list replaces only its own tags in the shared selection.
const replaceTags = (all: TriState, items: Tag[], selected: TriState): TriState => ({
  ...Object.fromEntries(
    Object.entries(all).filter(([tag]) => !items.some((item) => item.id === tag)),
  ),
  ...selected,
});

// Tag rows are built from the site's lists, so each needs its own handler.
const tagRow = (
  form: Form,
  id: string,
  title: string,
  items: Tag[],
  get: () => TriState,
  set: (value: TriState) => void,
) =>
  TriStateSelectRow(id, {
    title,
    layout: "flow",
    value: pick(get(), items),
    items,
    allowExclusion: true,
    allowEmptySelection: true,
    onValueChange: closureSelector(form, id, async (selected: TriState) =>
      set(replaceTags(get(), items, selected)),
    ),
  });

export class ToonkotsuSearchForm extends AdvancedSearchForm {
  private tags: TriState;
  private tagMode: string[];
  private detailed: TriState;
  private weight: string[];
  private spoilers: boolean;
  private ratings: string[];
  private types: string[];
  private statuses: string[];
  private demographics: string[];
  private chapters: string[];
  private score: string[];
  private updated: string[];
  private added: string[];
  private letter: string[];
  private year: string;
  private publisher: string;
  private author: string;
  private readonly sort?: string;
  private readonly siteTags: SiteTag[];
  private readonly publishers: string[];

  constructor(query: SearchQuery<SearchMetadata>, siteTags: SiteTag[], publishers: string[]) {
    super();
    const metadata = query.metadata ?? {};
    const one = (value?: string) => (value ? [value] : []);
    this.tags = metadata.tags ?? {};
    this.tagMode = [metadata.tagMode ?? "all"];
    this.detailed = metadata.detailed ?? {};
    this.weight = one(metadata.weight);
    this.spoilers = metadata.spoilers ?? false;
    this.ratings = metadata.ratings ?? getBrowseRatings();
    this.types = metadata.types ?? getTypes();
    this.statuses = metadata.statuses ?? [];
    this.demographics = metadata.demographics ?? [];
    this.chapters = one(metadata.chapters);
    this.score = one(metadata.score);
    this.updated = one(metadata.updated);
    this.added = one(metadata.added);
    this.letter = one(metadata.letter);
    this.year = metadata.year ?? "";
    this.publisher = metadata.publisher ?? "";
    this.author = metadata.author ?? "";
    this.sort = metadata.sort;
    this.siteTags = siteTags;
    this.publishers = publishers;
  }

  override getSections() {
    const publishers = [...new Set([...this.publishers, this.publisher].filter(Boolean))].map(
      (name) => ({ id: toId(name), title: name }),
    );
    return [
      Section("content", [
        SelectRow("content_ratings", {
          title: "Content Ratings",
          layout: "flow",
          value: this.ratings,
          items: CONTENT_RATING_OPTIONS,
          minItemCount: 1,
          maxItemCount: CONTENT_RATING_OPTIONS.length,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleRatingsChange"),
        }),
        SelectRow("types", {
          title: "Types",
          layout: "flow",
          value: this.types,
          items: TYPE_OPTIONS,
          minItemCount: 1,
          maxItemCount: TYPE_OPTIONS.length,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleTypesChange"),
        }),
        SelectRow("statuses", {
          title: "Status",
          layout: "flow",
          value: this.statuses,
          items: STATUS_OPTIONS,
          minItemCount: 0,
          maxItemCount: STATUS_OPTIONS.length,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleStatusesChange"),
        }),
        SelectRow("demographics", {
          title: "Demographics",
          layout: "flow",
          value: this.demographics,
          items: DEMOGRAPHIC_OPTIONS,
          minItemCount: 0,
          maxItemCount: DEMOGRAPHIC_OPTIONS.length,
          onValueChange: Application.Selector(
            this as ToonkotsuSearchForm,
            "handleDemographicsChange",
          ),
        }),
      ]),
      Section(
        { id: "tags", footer: TRI_STATE_FOOTER },
        TAG_GROUPS.map(({ id, title }) =>
          tagRow(
            this,
            id,
            title,
            this.siteTags
              .filter((tag) => tag.group === id)
              .map(({ name }) => ({ id: toId(name), title: name })),
            () => this.tags,
            (value) => (this.tags = value),
          ),
        ),
      ),
      Section(
        {
          id: "detailed",
          header: "Detailed Tags",
          footer: `${TRI_STATE_FOOTER} The weight and spoilers apply to included detailed tags.`,
        },
        [
          ...DETAILED_TAG_KINDS.map((kind) => {
            const form: DetailedKindForm = new DetailedKindForm(kind, (items) => {
              const id = `detailed_${kind.id}`;
              // The section edits this object in place before calling the handler.
              const value = pick(this.detailed, items);
              return TriStateSelectSection(form, {
                id,
                footer: TRI_STATE_FOOTER,
                layout: "flow",
                value,
                items,
                allowExclusion: true,
                allowEmptySelection: true,
                onValueChange: closureSelector(form, id, async () => {
                  this.detailed = replaceTags(this.detailed, items, value);
                }),
              });
            });
            return NavigationRow(`kind_${kind.id}`, { title: kind.title, form });
          }),
          SelectRow("weight", {
            title: "At Least",
            layout: "flow",
            value: this.weight,
            items: WEIGHT_OPTIONS,
            minItemCount: 0,
            maxItemCount: 1,
            onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleWeightChange"),
          }),
          ToggleRow("spoilers", {
            title: "Include Spoiler Tags",
            value: this.spoilers,
            onValueChange: Application.Selector(
              this as ToonkotsuSearchForm,
              "handleSpoilersChange",
            ),
          }),
        ],
      ),
      SelectSection(this, {
        id: "include_mode",
        header: "Include Mode",
        footer: "A title is left out if it has any excluded tag.",
        layout: "flow",
        value: this.tagMode,
        items: TAG_MODE_OPTIONS,
        minItemCount: 1,
        maxItemCount: 1,
      }),
      Section("filters", [
        SelectRow("chapters", {
          title: "Chapters",
          layout: "flow",
          value: this.chapters,
          items: CHAPTER_COUNT_OPTIONS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleChaptersChange"),
        }),
        SelectRow("score", {
          title: "Score",
          layout: "flow",
          value: this.score,
          items: SCORE_OPTIONS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleScoreChange"),
        }),
        SelectRow("updated", {
          title: "Updated",
          layout: "flow",
          value: this.updated,
          items: UPDATED_OPTIONS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleUpdatedChange"),
        }),
        SelectRow("added", {
          title: "Added",
          layout: "flow",
          value: this.added,
          items: ADDED_OPTIONS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleAddedChange"),
        }),
        SelectRow("letter", {
          title: "Starts With",
          layout: "flow",
          value: this.letter,
          items: LETTER_OPTIONS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleLetterChange"),
        }),
        InputRow("year", {
          title: "Year (e.g. 2015 or 2005-2009)",
          value: this.year,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleYearChange"),
        }),
        SelectRow("publisher", {
          title: "Publisher",
          layout: "list",
          value: this.publisher ? [toId(this.publisher)] : [],
          items: publishers,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handlePublisherChange"),
        }),
        // A staff name tapped on a title page fills the row whose id is `author`.
        InputRow("author", {
          title: "Author or Artist",
          value: this.author,
          onValueChange: Application.Selector(this as ToonkotsuSearchForm, "handleAuthorChange"),
        }),
      ]),
    ];
  }

  async handleRatingsChange(value: string[]): Promise<void> {
    this.ratings = value;
  }

  async handleTypesChange(value: string[]): Promise<void> {
    this.types = value;
  }

  async handleStatusesChange(value: string[]): Promise<void> {
    this.statuses = value;
  }

  async handleDemographicsChange(value: string[]): Promise<void> {
    this.demographics = value;
  }

  async handleWeightChange(value: string[]): Promise<void> {
    this.weight = value;
  }

  async handleSpoilersChange(value: boolean): Promise<void> {
    this.spoilers = value;
  }

  async handleChaptersChange(value: string[]): Promise<void> {
    this.chapters = value;
  }

  async handleScoreChange(value: string[]): Promise<void> {
    this.score = value;
  }

  async handleUpdatedChange(value: string[]): Promise<void> {
    this.updated = value;
  }

  async handleAddedChange(value: string[]): Promise<void> {
    this.added = value;
  }

  async handleLetterChange(value: string[]): Promise<void> {
    this.letter = value;
  }

  async handleYearChange(value: string): Promise<void> {
    this.year = value.replace(/[^\d-]/g, "").slice(0, 9);
  }

  async handlePublisherChange(value: string[]): Promise<void> {
    this.publisher = fromId(first(value));
  }

  async handleAuthorChange(value: string): Promise<void> {
    this.author = value;
  }

  // A chip's ranking (`list`) takes no filters, so an edited search leaves it out.
  override getSearchQueryMetadata(): SearchMetadata {
    const metadata: SearchMetadata = { ratings: this.ratings, types: this.types };
    if (Object.keys(this.tags).length) metadata.tags = this.tags;
    if (first(this.tagMode) === "any") metadata.tagMode = "any";
    if (Object.keys(this.detailed).length) metadata.detailed = this.detailed;
    if (this.weight.length) metadata.weight = first(this.weight);
    if (this.spoilers) metadata.spoilers = true;
    if (this.statuses.length) metadata.statuses = this.statuses;
    if (this.demographics.length) metadata.demographics = this.demographics;
    if (this.chapters.length) metadata.chapters = first(this.chapters);
    if (this.score.length) metadata.score = first(this.score);
    if (this.updated.length) metadata.updated = first(this.updated);
    if (this.added.length) metadata.added = first(this.added);
    if (this.letter.length) metadata.letter = first(this.letter);
    if (this.year) metadata.year = this.year;
    if (this.publisher) metadata.publisher = this.publisher;
    if (this.author) metadata.author = this.author;
    if (this.sort) metadata.sort = this.sort;
    return metadata;
  }
}
