// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  closureSelector,
  InputRow,
  Section,
  SelectRow,
  TriStateSelectRow,
  type FormSectionElement,
} from "@paperback/types";

import {
  CHAPTER_COUNTS,
  COUNTRIES,
  GENRES,
  SEASONS,
  UPDATE_DAYS,
  type SearchMetadata,
} from "../models";
import { toGenreId } from "../parsers";

export class SearchForm extends AdvancedSearchForm {
  private readonly search: Required<SearchMetadata>;

  constructor(metadata: SearchMetadata | undefined) {
    super();
    this.search = {
      country: [],
      updateDay: [],
      chapterCount: [],
      season: [],
      year: "",
      author: "",
      genres: {},
      ...metadata,
    };
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section("country", [
        SelectRow("country", {
          title: "Country",
          layout: "flow",
          value: this.search.country,
          items: COUNTRIES,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "country", async (value) => {
            this.search.country = value;
          }),
        }),
      ]),
      Section("updateDay", [
        SelectRow("updateDay", {
          title: "Update Day",
          layout: "flow",
          value: this.search.updateDay,
          items: UPDATE_DAYS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "updateDay", async (value) => {
            this.search.updateDay = value;
          }),
        }),
      ]),
      Section("chapterCount", [
        SelectRow("chapterCount", {
          title: "Chapters",
          layout: "flow",
          value: this.search.chapterCount,
          items: CHAPTER_COUNTS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "chapterCount", async (value) => {
            this.search.chapterCount = value;
          }),
        }),
      ]),
      Section("release", [
        SelectRow("season", {
          title: "Season",
          layout: "flow",
          value: this.search.season,
          items: SEASONS.map((season) => ({ id: season, title: season })),
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "season", async (value) => {
            this.search.season = value;
          }),
        }),
        InputRow("year", {
          title: "Year",
          value: this.search.year,
          onValueChange: closureSelector(this, "year", async (value) => {
            this.search.year = value.trim();
          }),
        }),
      ]),
      Section({ id: "author", footer: "Spelled as on the title page." }, [
        InputRow("author", {
          title: "Author",
          value: this.search.author,
          onValueChange: closureSelector(this, "author", async (value) => {
            this.search.author = value.trim();
          }),
        }),
      ]),
      Section("genres", [
        TriStateSelectRow("genres", {
          title: "Genres",
          layout: "flow",
          value: this.search.genres,
          items: GENRES.map((genre) => ({ id: toGenreId(genre), title: genre })),
          allowExclusion: true,
          allowEmptySelection: true,
          onValueChange: closureSelector(this, "genres", async (value) => {
            this.search.genres = value;
          }),
        }),
      ]),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    return this.search;
  }
}
