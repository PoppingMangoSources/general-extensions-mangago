/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  AdvancedSearchForm,
  closureSelector,
  InputRow,
  MenuRow,
  Section,
  SelectRow,
  TriStateSelectRow,
  type SearchQuery,
  type Tag,
} from "@paperback/types";

import {
  ADDED_OPTIONS,
  CONTENT_RATING_OPTIONS,
  DEMOGRAPHIC_OPTIONS,
  LETTER_OPTIONS,
  ORDER_OPTIONS,
  SCORE_OPTIONS,
  STATUS_OPTIONS,
  TAG_GROUPS,
  TAG_MODE_OPTIONS,
  TYPE_OPTIONS,
  UPDATED_OPTIONS,
  type SearchMetadata,
  type SiteTag,
  type TriState,
} from "../models";
import { toTagId } from "../parsers";
import { getBrowseRatings, getTypes } from "./settings";

type Field = Exclude<keyof SearchMetadata, "list" | "tags">;

export class ToonkotsuSearchForm extends AdvancedSearchForm {
  private metadata: SearchMetadata;

  constructor(
    query: SearchQuery<SearchMetadata>,
    private readonly tags: SiteTag[],
    private readonly publishers: string[],
  ) {
    super();
    // A chip's ranking has no filters, so editing it starts an ordinary search.
    const { list: _list, ...metadata } = query.metadata ?? {};
    this.metadata = { ratings: getBrowseRatings(), types: getTypes(), ...metadata };
  }

  private set(field: Field, value: string | string[]) {
    this.metadata = { ...this.metadata, [field]: value };
  }

  private select(
    field: "ratings" | "types" | "statuses" | "demographics",
    title: string,
    items: Tag[],
  ) {
    return SelectRow(field, {
      title,
      layout: "flow",
      value: this.metadata[field] ?? [],
      items,
      minItemCount: 0,
      maxItemCount: items.length,
      onValueChange: closureSelector(this, field, async (value: string[]) =>
        this.set(field, value),
      ),
    });
  }

  private menu(
    field: "tagMode" | "score" | "updated" | "added" | "letter" | "order",
    title: string,
    items: Tag[],
  ) {
    return MenuRow(field, {
      title,
      value: this.metadata[field] ?? items[0]?.id,
      items,
      onSelect: closureSelector(this, field, async (value: string) => {
        this.set(field, value);
        this.reloadForm();
      }),
    });
  }

  private input(
    field: "author" | "yearFrom" | "yearTo" | "chaptersMin" | "chaptersMax",
    id: string,
    title: string,
  ) {
    return InputRow(id, {
      title,
      value: this.metadata[field] ?? "",
      onValueChange: closureSelector(this, id, async (value: string) => this.set(field, value)),
    });
  }

  override getSections() {
    const selected = this.metadata.tags ?? {};
    return [
      Section({ id: "tags", header: "Tags" }, [
        ...TAG_GROUPS.map(({ id, title }) => {
          const items = this.tags
            .filter((tag) => tag.group === id)
            .map(({ name }) => ({ id: toTagId(name), title: name }));
          const ids = new Set(items.map((item) => item.id));
          return TriStateSelectRow(id, {
            title,
            layout: "list",
            value: Object.fromEntries(Object.entries(selected).filter(([tag]) => ids.has(tag))),
            items,
            allowExclusion: true,
            allowEmptySelection: true,
            onValueChange: closureSelector(this, id, async (value: TriState) => {
              this.metadata = {
                ...this.metadata,
                tags: {
                  ...Object.fromEntries(
                    Object.entries(this.metadata.tags ?? {}).filter(([tag]) => !ids.has(tag)),
                  ),
                  ...value,
                },
              };
            }),
          });
        }),
        this.menu("tagMode", "Tag Mode", TAG_MODE_OPTIONS),
      ]),
      Section(
        {
          id: "filters",
          header: "Filters",
          footer:
            "These override the settings' ratings, types and blocked publishers for this search.",
        },
        [
          this.select("ratings", "Content Rating", CONTENT_RATING_OPTIONS),
          this.select("types", "Type", TYPE_OPTIONS),
          this.select("statuses", "Status", STATUS_OPTIONS),
          this.select("demographics", "Demographic", DEMOGRAPHIC_OPTIONS),
          SelectRow("publisher", {
            title: "Publisher",
            layout: "list",
            value: this.metadata.publisher ? [this.metadata.publisher] : [],
            items: this.publishers.map((name) => ({ id: name, title: name })),
            minItemCount: 0,
            maxItemCount: 1,
            onValueChange: closureSelector(this, "publisher", async (value: string[]) =>
              this.set("publisher", value[0] ?? ""),
            ),
          }),
          this.menu("score", "Score", SCORE_OPTIONS),
          this.menu("updated", "Updated", UPDATED_OPTIONS),
          this.menu("added", "Added", ADDED_OPTIONS),
          this.menu("letter", "Starts With", LETTER_OPTIONS),
        ],
      ),
      Section({ id: "ranges", header: "Ranges" }, [
        this.input("yearFrom", "year_from", "Year From"),
        this.input("yearTo", "year_to", "Year To"),
        this.input("chaptersMin", "chapters_min", "Chapters From"),
        this.input("chaptersMax", "chapters_max", "Chapters To"),
      ]),
      // A staff name tapped on a title page fills the row whose id is `author`.
      Section({ id: "creator", header: "Creator" }, [
        this.input("author", "author", "Author or Artist"),
      ]),
      // Paperback's sort menu has no direction of its own.
      Section("order", [this.menu("order", "Order", ORDER_OPTIONS)]),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    return this.metadata;
  }
}
