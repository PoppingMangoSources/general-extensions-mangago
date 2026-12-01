---
title: Chikari
type: subsystem
created: 2026-11-03
updated: 2026-12-01
sources:
  - code: src/Chikari/services/network.ts
  - code: src/Chikari/main.ts
  - code: src/Chikari/implementations/search-results-providing/main.ts
  - code: src/Chikari/implementations/shared/parsers.ts
  - code: src/Chikari/implementations/chapter-providing/parsers.ts
  - code: src/Chikari/implementations/discover-section-providing/main.ts
  - code: src/Chikari/implementations/settings-form-providing/main.ts
  - code: test/unit/Chikari.test.ts
  - ext: https://chikari.moe/
verified_at: pending
---

# Chikari

## Hidden Gems, 2026-12-01

Hidden Gems appears immediately below Trending Comics as a simple carousel. Read the
`hidden-gems` row from `/api/home` and preserve its full order. The homepage shelf differs from
the broader `/api/series?sort=gems` ranking: the website's See More link opens that separate
search ranking. Keep the broader ranking as a search sort, but do not use it to populate the
homepage shelf or invent pagination for the curated row. Its size comes from the response;
there is no client-side 12-card cap.

The shelf includes selected comic types plus novels and applies content ratings and genre/tag
exclusions in the homepage request. Default comic types include OEL, giving this mixed shelf
all five site types; saved comic-type selections still take precedence. This inclusive comic
default also applies to the other comic sections when no selection is saved. Novel cards retain
their `novel:<slug>` ids.

Section schema 4 adds Hidden Gems once for existing installations, inserting it after Trending
Comics in saved section orders. It preserves other hidden sections, including Random and
Complete & Bingeable, and subsequent visits preserve a user's choice to hide Hidden Gems.

Verified in the working tree based on `46c37dd1501d4cf501ccb4f2b7177d938819cf3f`: Firecrawl
and Browser Use confirmed the separate homepage shelf and search destination. Their fresh
browser used three comic types by default; the user's screenshot selects all five, so compare
the same type selections. The five-type API response and source carousel matched all 12 ids in
order, starting with `absolute-master-of-the-senate`, `novel:sovereign-of-the-three-realms`, and
`novel:found-100-million-in-my-rented-apartment`. The first card opened its correct details.
Regression tests distinguish the homepage feed from the browse ranking, preserve mixed ids and
filters, and verify that a longer curated row is not truncated. Native carousel rendering remains
a device check.

## Chapter pagination, 2026-12-01

Reproduced on `042f73b47d0e1c3098ca6a0dcc1e7b90778ab045`: requesting
`/api/series/overgeared/chapters?order=asc&limit=100000&offset=0` returns only 200
items, with `total: 351` and `limit: 200`. The last returned chapter is 199, so treating
that response as the full list hides chapters 200 through 350.

Comic lists request 200 entries at a time. Advance the offset by the raw items actually
returned and keep fetching until their count reaches `total`, stopping on an empty page.
Count the API entries before expanding scanlator versions; the same chapter number can have
several versions. Do not stop just because a page is shorter than the requested limit, since
the server may lower its cap again. Requests remain sequential through the SDK request manager.

Novels use the same paging loop but retain their separate `/api/novels/<slug>/chapters`
route and 500-entry requests. Preserve the site's numbers: Shadow Slave has 3,258 returned
chapters but its final chapter id is `3358`, not `3258`.

The working-tree fix based on that revision passed 12 offline Chikari tests and six default
live tests under Node 24. A focused live check returned all 351 Overgeared chapter numbers
(0 through 350), expanded into 1,000 automatic and scanlator entries with unique ids; chapter
`350@asura` returned 22 image URLs. Shadow Slave returned all 3,258 chapters and chapter `1`
returned non-empty novel XHTML. Device chapter refresh and reader rendering remain unverified.

## Shared listings, separate readers

Verified against public responses on 2026-11-03 and the supplied site captures:

- `/api/series?type=novel` lists novels. Mixed types share this endpoint, one ordering and one
  offset. Preserve the returned `medium` when assigning source ids.
- `/api/home?type=novel` serves novel home rows. Send content ratings and genre/tag exclusions
  here as for comics; the old `/api/novels/home` returns 404.
- `/api/genres?novels=true` and `/api/tags?novels=true` include the novel taxonomy. The old
  `/api/novels/genres` and `/api/novels/tags` return 404. Each option list needs one fetch.
- `/api/novels/<slug>`, `/api/novels/<slug>/chapters` and
  `/api/novels/<slug>/chapters/<number>/read` remain the novel detail, chapter and reader
  routes. Do not replace these with `/api/series`: `shadow-slave` exists as both a comic
  and a novel, with different chapter lists.

The persisted novel id remains `novel:<slug>`; comic ids remain plain slugs. Default chapter ids
remain the site's number or `oneshot`. The unified listing does not require a library migration.

Novel chapter lists use `items`, `total`, `limit` and `offset`; keep paging until the reported
total is collected. The reader supplies `body` text with inline HTML and `locked` / `lock_reason`;
serialize unlocked content as XHTML and retain the access error for a locked chapter. The public
Shadow Slave chapter 1 returned an unlocked body during verification; no captured text or
account data is stored here.

The body mixes newline-separated paragraphs with real `<i>`, `<b>` and other HTML emphasis,
so escaping the entire body renders the tags as literal text. Wrap the paragraphs, parse the
fragment through Cheerio and serialize with `xml: true`, preserving emphasis while escaping
text and closing void elements for Readium. Remove scripts, styles, iframes and forms. Verified
on 2026-11-03 against the site's rendered HTML and public API for This Game Is Too Realistic,
chapter id `1600` (site title Chapter 784.1): its final paragraph is italicized on the website.
The generated XHTML passed strict libxml2 validation; all 42 paragraph texts and four italic
elements matched the site's rendered article. Rendering in Paperback still needs a device check.

Trending periods are encoded in `sort` as `trending-day`, `trending-week` and
`trending-month`. Direct probes on 2026-11-03 returned different daily and monthly rankings;
`sort=trending&period=day` and `period=month` both returned the weekly order. Keep the mapping
in `buildSeriesUrl` when using the shared listing for novels.

## Scanlator versions

Comic chapter lists include each chapter's `scans`, with `slug`, `name` and `created_at`.
Expose only those named uploads through Paperback's chapter `version` field when scans are
listed. An explicit choice keeps its existing `<number>@<encoded-scan-slug>` id. Emit one
`Automatic` fallback with the bare chapter id only when `scans` is absent or empty. Novels retain
their original chapter ids without scanlator versions. No per-chapter lookup is needed to build
the choices.

The reader accepts `/api/series/<slug>/chapters/<number>?scan=<slug>`. Decode the scan slug once
into the query, and preserve the full selected chapter id in the result. Refuse a response that
sets `scan_fallback` or returns another `scan`, so an explicit choice never silently opens a
different translation. Old bare Automatic ids remain accepted by the reader, using the site's
default behavior. Their read marks are not migrated to a named scan because the old id does not
identify which group was read; device refresh and progress behavior remain unverified.

Verified on 2026-12-01 in the working tree based on
`488cbbccc2c417c6cbe317f09d73858ae23ef8e9`: Myst, Might, Mayhem returned 129 chapter numbers,
expanded into 397 named uploads with no Automatic rows. Chapter 126 lists only Asura and Lagoon
Scans. Both `126@asura` and the legacy bare id `126` returned 24 reader image URLs. Regression
tests cover missing/empty scan lists, existing named and legacy reader ids, dates, chapter zero,
decimal numbering, novel behavior, and pagination without synthetic Automatic duplicates.

Verified live on 2026-11-03 with Omniscient Reader chapter 1: `scan=asura` returned 14 pages,
while `scan=official` returned 167 pages; both reported the requested scan without fallback.

## Random and Complete & Bingeable

Both Discover carousels use the shared `/api/series` listing, include novels plus the selected
comic types, and retain content ratings and excluded genres/tags. Both also appear as search
sorts. `sort=bingeable` uses the site's ranking; it currently returns completed comics and no
novel results. An empty response ends paging normally.

`sort=random&seed=<integer>` repeats the same order across offsets. Generate a seed on the first
page and carry it in paging metadata, not instance state. A refresh starts a new seed. Live
probes verified that two three-item pages concatenate to the same six-item page, and another
seed changes the order. Each section page makes one request without per-card enrichment.

Section settings schema 3 adds the two sections once for existing installations, preserving
other hidden sections. Users can then hide or reorder them as usual; upgrading from schema 2
does not re-enable previously hidden novel sections.

## Regression coverage

`test/unit/Chikari.test.ts` covers mixed search ids and order, novel ranking chips, one-offset
paging, filtered novel home rows, shared taxonomy, the separate reader routes, chapter
pagination and locked/empty/XHTML reader handling, including nested bold/italic formatting,
entities and line breaks. It also checks scanlator ids, version labels,
dates, selected reader requests and fallback rejection; seeded Random search/Discover paging,
refresh, empty results, list filters and section visibility migration. `src/tests/Chikari.ts`
stays the generated SDK baseline; deeper Discover and novel coverage belongs in the unit suite
and live probes. Device chapter-version selection and carousel rendering remain unverified.

## Listing presentation, 2026-11-04

Ordinary Discover/update/search subtitles now contain at most two facts, with the actual latest
chapter first. Mixed catalogs prefer type as the second fact; ratings or views are used when
appropriate and available. Known totals use `N Chs`, never a fabricated latest chapter.
Hero view counts are compact numbers without repeating their icon's meaning. All formatting
uses existing listing fields and adds no per-title network requests. Regression tests assert
actual outputs, missing fields, chapter zero and latest-versus-total distinctions.

The formatting revision passed ten source regression tests, six baseline live tests and a live
Discover/chip/search presentation check. Native app appearance remains a device check.
