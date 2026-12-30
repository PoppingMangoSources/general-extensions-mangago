// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  closureSelector,
  Section,
  SelectRow,
  TriStateSelectRow,
  type FormSectionElement,
} from "@paperback/types";

import { COUNTRIES, GENRES, type SearchMetadata } from "../models";
import { toGenreId } from "../parsers";

export class SearchForm extends AdvancedSearchForm {
  private readonly search: Required<SearchMetadata>;

  constructor(metadata: SearchMetadata | undefined) {
    super();
    this.search = { country: [], genres: {}, ...metadata };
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
