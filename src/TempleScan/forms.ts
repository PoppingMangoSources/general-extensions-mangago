/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import {
  AdvancedSearchForm,
  Form,
  Section,
  SelectSection,
  ToggleRow,
  type SearchQuery,
} from "@paperback/types";

import { GENRE_OPTIONS, STATUS_OPTIONS, TYPE_OPTIONS, type SearchMetadata } from "./models";

const SHOW_PAID_CHAPTERS_KEY = "templescan.showPaidChapters";

export const getShowPaidChapters = (): boolean =>
  Application.getState(SHOW_PAID_CHAPTERS_KEY) === true;

export class TempleScanSettingsForm extends Form {
  private showPaidChapters = getShowPaidChapters();

  async updateShowPaidChapters(value: boolean): Promise<void> {
    this.showPaidChapters = value;
    Application.setState(value, SHOW_PAID_CHAPTERS_KEY);
  }

  override getSections() {
    return [
      Section(
        {
          id: "chapters",
          footer: "Paid chapters need to be unlocked on the website before reading.",
        },
        [
          ToggleRow("show_paid_chapters", {
            title: "Show Paid Chapters",
            value: this.showPaidChapters,
            onValueChange: Application.Selector(
              this as TempleScanSettingsForm,
              "updateShowPaidChapters",
            ),
          }),
        ],
      ),
    ];
  }
}

export class TempleScanAdvancedSearchForm extends AdvancedSearchForm {
  private type: string[];
  private status: string[];
  private genres: string[];

  constructor(searchQuery: SearchQuery<SearchMetadata>) {
    super();
    const { type, status, genres = [] } = searchQuery.metadata ?? {};
    this.type = type ? [type] : [];
    this.status = status ? [status] : [];
    this.genres = [...genres];
  }

  // The app crashes on a key set to undefined, so an unset filter leaves its key out.
  override getSearchQueryMetadata(): SearchMetadata {
    return {
      ...(this.type[0] ? { type: this.type[0] } : {}),
      ...(this.status[0] ? { status: this.status[0] } : {}),
      ...(this.genres.length ? { genres: [...this.genres] } : {}),
    };
  }

  override getSections() {
    return [
      SelectSection(this, {
        id: "type",
        header: "Type",
        layout: "flow",
        value: this.type,
        items: TYPE_OPTIONS,
        minItemCount: 0,
        maxItemCount: 1,
      }),
      SelectSection(this, {
        id: "status",
        header: "Status",
        layout: "flow",
        value: this.status,
        items: STATUS_OPTIONS,
        minItemCount: 0,
        maxItemCount: 1,
      }),
      SelectSection(this, {
        id: "genres",
        header: "Genres",
        footer: "Shows series that have every genre chosen.",
        layout: "flow",
        value: this.genres,
        items: GENRE_OPTIONS,
        minItemCount: 0,
        maxItemCount: GENRE_OPTIONS.length,
      }),
    ];
  }
}
