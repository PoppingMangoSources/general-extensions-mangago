// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  closureSelector,
  Form,
  Section,
  SelectRow,
  ToggleRow,
  TriStateSelectRow,
  type FormSectionElement,
  type Tag,
} from "@paperback/types";

import { GENRE_MATCHES, STATUSES, type GenreStates, type SearchMetadata } from "./models";

export function getHideAdultNovels(): boolean {
  return (Application.getState("novelarchive_hide_adult") as boolean | undefined) ?? true;
}

export function setHideAdultNovels(value: boolean): void {
  Application.setState(value, "novelarchive_hide_adult");
}

export function getHideMtl(): boolean {
  return (Application.getState("novelarchive_hide_mtl") as boolean | undefined) ?? false;
}

export function setHideMtl(value: boolean): void {
  Application.setState(value, "novelarchive_hide_mtl");
}

export function getDefaultGenres(): GenreStates {
  return (Application.getState("novelarchive_default_genres") as GenreStates | undefined) ?? {};
}

export function setDefaultGenres(value: GenreStates): void {
  Application.setState(value, "novelarchive_default_genres");
}

export function getDefaultSearch(): SearchMetadata {
  return {
    status: "all",
    source: "all",
    hideAdult: getHideAdultNovels(),
    genreMatch: "all",
    genres: getDefaultGenres(),
  };
}

export class SettingsForm extends Form {
  private readonly genres: Tag[];

  constructor(genres: Tag[]) {
    super();
    this.genres = genres;
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section(
        {
          id: "browse",
          footer: "Applies to Discover and search. Genres picked in a search replace the defaults.",
        },
        [
          ToggleRow("hideAdultNovels", {
            title: "Hide Adult Novels",
            value: getHideAdultNovels(),
            onValueChange: closureSelector(this, "hideAdultNovels", async (value) => {
              setHideAdultNovels(value);
              Application.invalidateDiscoverSections();
              this.reloadForm();
            }),
          }),
          ToggleRow("hideMtl", {
            title: "Hide MTL",
            subtitle: "Hides novels and chapters with MTL in their title",
            value: getHideMtl(),
            onValueChange: closureSelector(this, "hideMtl", async (value) => {
              setHideMtl(value);
              Application.invalidateDiscoverSections();
              this.reloadForm();
            }),
          }),
          TriStateSelectRow("defaultGenres", {
            title: "Default Genres",
            layout: "flow",
            value: getDefaultGenres(),
            items: this.genres,
            allowExclusion: true,
            allowEmptySelection: true,
            onValueChange: closureSelector(this, "defaultGenres", async (value) => {
              setDefaultGenres(value);
              Application.invalidateDiscoverSections();
              this.reloadForm();
            }),
          }),
        ],
      ),
    ];
  }
}

export class SearchForm extends AdvancedSearchForm {
  private readonly search: SearchMetadata;
  private readonly genres: Tag[];
  private readonly sources: Tag[];

  constructor(metadata: SearchMetadata | undefined, genres: Tag[], sources: Tag[]) {
    super();
    this.genres = genres;
    this.sources = sources;
    this.search = { ...getDefaultSearch(), ...metadata };
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section("library", [
        SelectRow("status", {
          title: "Status",
          layout: "flow",
          value: [this.search.status],
          items: STATUSES,
          minItemCount: 1,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "status", async (value) => {
            this.search.status = value[0] ?? "all";
          }),
        }),
        SelectRow("source", {
          title: "Source",
          layout: "list",
          value: [this.search.source],
          items: [{ id: "all", title: "All" }, ...this.sources],
          minItemCount: 1,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "source", async (value) => {
            this.search.source = value[0] ?? "all";
          }),
        }),
        ToggleRow("hideAdult", {
          title: "Hide Adult Novels",
          value: this.search.hideAdult,
          onValueChange: closureSelector(this, "hideAdult", async (value) => {
            this.search.hideAdult = value;
            this.reloadForm();
          }),
        }),
      ]),
      Section({ id: "genres", footer: "Tap once to include, twice to exclude." }, [
        TriStateSelectRow("genres", {
          title: "Genres",
          layout: "flow",
          value: this.search.genres,
          items: this.genres,
          allowExclusion: true,
          allowEmptySelection: true,
          onValueChange: closureSelector(this, "genres", async (value) => {
            this.search.genres = value;
          }),
        }),
        SelectRow("genreMatch", {
          title: "Genre Match",
          layout: "flow",
          value: [this.search.genreMatch],
          items: GENRE_MATCHES,
          minItemCount: 1,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "genreMatch", async (value) => {
            this.search.genreMatch = value[0] ?? "all";
          }),
        }),
      ]),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    return this.search;
  }
}
