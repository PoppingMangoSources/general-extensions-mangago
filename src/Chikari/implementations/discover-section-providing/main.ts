/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

import type { DiscoverSection, DiscoverSectionItem, PagedResults } from "@paperback/types";

import type { ChikariImplementation } from "../../main";
import { fetchHome } from "../../services/network";
import { toSearchResultItem } from "../search-results-providing/parsers";
import {
  getPreferences,
  getSectionOrder,
  getVisibleSections,
} from "../settings-form-providing/main";
import type { PageMetadata } from "../shared/models";
import {
  BOOKMARK_PERIOD_FILTERS,
  PERIOD_FILTERS,
  RECENTLY_ADDED_TYPE_FILTERS,
  SECTIONS,
  SECTION_DEFINITIONS,
  TYPE_FILTERS,
} from "./models";
import {
  findHomeRow,
  toFeaturedItem,
  toPeriodFilterItems,
  toRecentlyUpdatedItem,
  toTypeFilterItems,
} from "./parsers";

export class DiscoverProvider {
  async getDiscoverSections(): Promise<DiscoverSection[]> {
    const visible = new Set(getVisibleSections());
    return getSectionOrder()
      .filter((id) => visible.has(id))
      .map((id) => SECTION_DEFINITIONS[id]);
  }

  async getDiscoverSectionItems(
    this: ChikariImplementation,
    section: DiscoverSection,
    metadata?: PageMetadata,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    switch (section.id) {
      case SECTIONS.FEATURED:
        return this.getFeaturedSection();
      case SECTIONS.TRENDING:
        return this.getTrendingSection();
      case SECTIONS.TRENDING_NOVELS:
        return this.getTrendingNovelsSection();
      case SECTIONS.RECENTLY_ADDED:
        return this.getRecentlyAddedSection();
      case SECTIONS.RECENTLY_UPDATED:
        return this.getRecentlyUpdatedSection();
      case SECTIONS.RECENTLY_UPDATED_NOVELS:
        return this.getRecentlyUpdatedNovelsSection();
      case SECTIONS.MOST_BOOKMARKED:
        return this.getMostBookmarkedSection();
      case SECTIONS.MOST_BOOKMARKED_NOVELS:
        return this.getMostBookmarkedNovelsSection();
      case SECTIONS.POPULAR:
        return this.getPopularSection();
      case SECTIONS.TOP_RATED:
        return this.getTopRatedSection();
      case SECTIONS.HIDDEN_GEMS: {
        const preferences = getPreferences();
        const response = await fetchHome({
          ...preferences,
          types: [...preferences.types, "novel"],
        });
        return {
          items: (response.rows.find((row) => row.slug === SECTIONS.HIDDEN_GEMS)?.items ?? []).map(
            (series) => {
              const item = toSearchResultItem(series);
              return {
                type: "simpleCarouselItem",
                mangaId: item.mangaId,
                title: item.title,
                imageUrl: item.imageUrl,
                subtitle: item.subtitle,
                contentRating: item.contentRating,
              };
            },
          ),
        };
      }
      case SECTIONS.RANDOM:
      case SECTIONS.BINGEABLE: {
        const result = await this.getSearchResults(
          {
            title: "",
            metadata: {
              sort: section.id === SECTIONS.RANDOM ? "random" : "bingeable",
              types: [...getPreferences().types, "novel"],
            },
          },
          metadata,
        );
        return {
          ...result,
          items: result.items.map((item) => ({
            type: "simpleCarouselItem",
            mangaId: item.mangaId,
            title: item.title,
            imageUrl: item.imageUrl,
            subtitle: item.subtitle,
            contentRating: item.contentRating,
          })),
        };
      }
      default:
        return { items: [] };
    }
  }

  async getFeaturedSection(
    this: ChikariImplementation,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    return {
      items: findHomeRow(await this.getHomeData(), "popular", "comic").map(toFeaturedItem),
    };
  }

  // Untyped search metadata defaults to every medium, novels included.
  async getTrendingSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return { items: toPeriodFilterItems(PERIOD_FILTERS, "trending", getPreferences().types) };
  }

  async getTrendingNovelsSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return { items: toPeriodFilterItems(PERIOD_FILTERS, "trending", ["novel"]) };
  }

  async getRecentlyAddedSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return { items: toTypeFilterItems(RECENTLY_ADDED_TYPE_FILTERS, "added") };
  }

  async getRecentlyUpdatedSection(
    this: ChikariImplementation,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    return {
      items: findHomeRow(await this.getHomeData(), "recently-updated", "comic").flatMap(
        (series) => {
          const item = toRecentlyUpdatedItem(series);
          return item ? [item] : [];
        },
      ),
    };
  }

  async getRecentlyUpdatedNovelsSection(
    this: ChikariImplementation,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    return {
      items: findHomeRow(await this.getNovelHomeData(), "recently-updated", "novel").flatMap(
        (series) => {
          const item = toRecentlyUpdatedItem(series, "novel");
          return item ? [item] : [];
        },
      ),
    };
  }

  async getMostBookmarkedSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return {
      items: toPeriodFilterItems(
        BOOKMARK_PERIOD_FILTERS,
        "most_bookmarked",
        getPreferences().types,
      ),
    };
  }

  async getMostBookmarkedNovelsSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return {
      items: toPeriodFilterItems(BOOKMARK_PERIOD_FILTERS, "most_bookmarked", ["novel"]),
    };
  }

  async getPopularSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return { items: toTypeFilterItems(TYPE_FILTERS, "popular") };
  }

  async getTopRatedSection(): Promise<PagedResults<DiscoverSectionItem>> {
    return { items: toTypeFilterItems(TYPE_FILTERS, "top_rated") };
  }
}
