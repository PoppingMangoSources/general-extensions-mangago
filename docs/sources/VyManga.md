---
title: VyManga
type: subsystem
created: 2026-11-12
updated: 2026-12-21
sources:
  - code: src/VyManga/
  - code: test/unit/VyManga.test.ts
  - ext: https://mangavyvy.net
verified_at: pending
---

## Site redesign (2026-12-21)

The site moved every page to a new layout, and the source returned no listings until alpha.25.
Checked against live pages on 2026-12-21:

- Cards are `.comic-card > a` with an `h3` title, an `img` (lazy ones keep the cover in
  `data-src` over a blank `src`) and a `p` under the title reading `Ch. 253`, or
  `No chapters yet`, which gets no subtitle. `img.cover-adult` marks an adult card.
- Popular Manga is the home page's `article.hero-slide` carousel (16 slides), not a sorted
  search: each slide lists `fa-star` `8.57/10 (7,035)`, `fa-eye` `12,988,656`, the status and
  `fa-user-edit` authors, then genre chips and `.v2-desc`. The featured item shows the authors
  as its supertitle, the description as its summary, and the rating and compact views as info
  items. A rating with `(0)` votes is left out, and the site's `--` is not an author.
- Series details are in `.div-manga`: `img.manga-cover-main`, `h1`, a `dt`/`dd` list for Authors,
  Artists and Genres, and the status badge among `.v2-hero-head span span`.
- A chapter row has `.v2-ch-vol` (only when the site knows the volume), `.v2-ch-name` and
  `.v2-ch-date`. The chapter title stays the whole label, `Vol.1 Chapter 6`, because the reader
  finds a chapter's current link by its saved title, and that is what the old layout printed.
  Before alpha.25 a volume row's title read only `Vol.1`.
- Genre chips are `.checkbox-genre[data-value]` with the name as their own text; the cached list
  moved to a new state key so a list cached from the old page is not reused.
- ⚠️ Slugs hold `_` and `+`: `define-the-relationship_-l` and `define-the-relationship` are two
  different series (covers 70336 and 56313), and `sign+` is a series. The old id pattern cut the
  first to the second and dropped the others. Ids are now the whole path segment.
- Reader pages are `.carousel-item > img[data-src]`; the page holds other images outside the
  carousel (96 carousel images of 116 on the sampled chapter).

### Title page extras (alpha.26)

- `.v2-hero-head > p` is the original title (`타원을 그리는 법`), sometimes several joined by `;`.
- The hero lists `fa-star` `<strong>9.06</strong>/10 (57 votes)`, `fa-eye` `109,896` and
  `fa-bookmark` `583 followers`. The score becomes the rating (score / 10) unless it has 0 votes;
  views and followers go into Additional Info, compacted.
- Same Author/Artist is `.v2-same-author` (absent when there are none) and Recommendations is
  `.div-recommendations` (9 cards), both ordinary `.comic-card > a` cards, shown as relation
  sections. A card can read `Ch. 125 · Side Story 25`; only the first number is the chapter.
- Left out: Duplicated Manga (`showManga(82003)` loads `/api/manga-detail/{id}`, a modal with
  no slug, so it cannot be opened), the gallery (`.owl-carousel img.item`, page previews from
  the chapters, not artwork) and the collections list (not titles).

## Expiring chapter links

Compared the reader with the current Keiyoushi VyvyManga implementation on
2026-11-12. The series page supplies outbound URLs such as
`https://aovheroes.com/rds/br/rdsd?data=<expiring-value>` rather than permanent
chapter URLs. A link saved when chapters were listed can expire before reading.

The reader now reloads the series page to obtain the current link for the
saved chapter label. An exact URL match is preferred; otherwise only a unique
matching label is accepted. Missing or ambiguous matches request a chapter-list
refresh instead of opening a different upload. Saved manga and chapter IDs are
unchanged, including the ID returned in ChapterDetails.

Unit tests cover expired-to-current URL replacement, unchanged saved IDs,
missing chapters and ambiguous labels. Device rendering remains unverified.

The live reader for Karasugaoka Don't be shy!!, Vol.1 Chapter 6, returned 62
pages with the original saved ID. Its first sampled image downloaded as JPEG.
The last sampled URL returned a 195-byte `Site Unavailable` HTML document,
so that sample is unverified rather than an image-loading pass.
