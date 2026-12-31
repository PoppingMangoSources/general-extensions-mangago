---
title: YaoiMe
type: subsystem
created: 2026-11-02
updated: 2026-12-31
sources:
  - code: src/YaoiMe/parsers.ts
  - code: src/YaoiMe/forms.ts
  - code: src/YaoiMe/network.ts
  - code: test/unit/YaoiMe.test.ts
  - code: test/unit/YaoiMeReader.test.ts
  - ext: https://yaoi.me
verified_at: pending
---

# YaoiMe

## How it asks the site, 2026-12-30

> ⚠️ Covers (`/i/c/<hash>`) and pages (`/i/p/<hash>`) have no file extension, and `ignoreImages`
> only skips addresses that end in one. Until alpha.12 every cover and page waited in the
> five-per-two-seconds request limit, which made the whole source slow. `YaoiMeRateLimiter` skips
> `/i/` addresses itself.

- **Reader**: `/api/reader/chapter`, with the path and time signed by HMAC-SHA256. The page list
  comes sealed with AES-GCM and `unsealPages` opens it. Until alpha.12 the source searched the site's
  scripts for a key the site no longer exposes, so every chapter failed after several requests.
  A chapter missing any page hash is an error rather than a short chapter, and the site's own
  `error` text is shown.
- **Home**: every row comes from one home request. The settings cookie's `home` list names the shown rows,
  then the hidden ones with a leading `-`. More of a row loads `/discover/<id>` without the titles
  already shown; Latest continues through `/browse` sorted by update, because `/discover/latest` is
  a 404. Popular Updates has nothing more.
- **Cookies**: Hidden Genres, Hidden Tags and Title Language are the site's own settings, sent as
  its settings cookie on pages the site renders. Browse sends the search's own languages, types and
  ratings there, since the saved ones would narrow a search a second time.
- **Title page**: details and the chapter list are the same page, so the next `getChapters` reuses
  the one details loaded. An update check drops it first.
- **Genres** are a constant of 38; tags still load once from `/browse`.
- An upload marked `d` was removed by the site and is skipped when another upload of it opens.

The parsers and the page-list decryption were checked against saved live pages on 2026-12-30.
Requests to the signed reader endpoint get a 403 from Cloudflare on this machine, so opening a
chapter still needs a phone.

## Sorts and filters, 2026-12-31

Checked live against the site's own sort menu, its filter panel's script and the result counts.

- **Relevance** is the site's default for a search with text. Without text its menu leaves it out, and
  `sort=relevance` answers with the latest updates. Relevance and Random take no `dir`. Until
  alpha.13 every search was sorted by update, so "passion" did not open on Passion.

> ⚠️ Relevance leads our sort list with or without text. Alpha.13 listed it only once there was text,
> and on a phone a search for "passion" still opened on Recently Updated (screenshot, 2026-12-31).

- The menu's other sorts are `az`, `update`, `create`, `random`, `popular`, `rating`, `chapters`,
  `pages`, `year`, `volumes` and `pubstart`, each but Random with a reverse.
  Both directions carry the site's name and an arrow (owner's choice, alpha.15): ↓ has the highest or
  newest first, ↑ the lowest, the oldest or A to Z.

> ⚠️ `popular` sorts by rank, so `asc` is the most popular. Until alpha.13 Most Popular sent `desc`
> and listed the least popular titles.

> ⚠️ `type`, `content`, `status` and `demographic` each take **one** value. A comma-separated list
> filters nothing: `type=manga,manhwa` returned all 47,759 English titles. Until alpha.13 a search
> with several of them, or with one rating or type hidden in the settings, was not filtered. One
> type or rating goes in the address; several go in the settings cookie as the rest being hidden.
> Status and demographic have no such setting, so the form takes one, like the site's.

- The cookie leaves in the titles the site has no type or rating for (about 4,500 in English).
- `langs`, `genre`, `without`, `tags` and `withoutTags` do take lists; two genres mean both.
- Updated Within offers the site's five choices. The two rating fields are out of 100.
- The browse state also has a `source` value (`source=comix` narrows the list), but the site shows no
  control or list of names for it, so the form does not offer it.

## Coverless cards

A native device report on 2026-11-04 rejected the entire Latest section because one card's
`imageUrl` was empty. The same day's live home page contained a coverless Where Love Goes
card: the website renders an inline text/SVG placeholder rather than an image. Cover parsing
now uses the site's verified `/apple-icon.png` fallback whenever no cover is supplied, both
in lists and details. The PNG returned HTTP 200. This preserves the title without another
request per card. A 31-card regression fixture covers a missing cover at index 28 and checks
every output URL and chapter-zero subtitle.

## Advanced search metadata

Unset fields previously returned `undefined` values. The form now builds sparse metadata
and omits unset values and empty strings. Explicit empty language, type and rating selections
remain in metadata so they override saved defaults. Regression coverage checks that no unset value
crosses the native bridge. The original device risk recorded in this page is resolved in code;
submitting the form and rendering the revised feed still require device verification.

## Presentation

Listings use chapter plus type when known, with rating as fallback, and never exceed two
subtitle facts. Cover URLs and chapter numbers are derived from the existing page response.

The live Latest check returned 36 valid image URLs, including the site-icon fallback. The
baseline browse request returned HTTP 403 on this machine, leaving its dependent details,
chapters and reader tests unverified. This does not establish a reader failure in the app.

## Webtoon flag, 2026-11-07

`MangaInfo.isWebtoon` (types alpha.93) comes from the type shown in the series header: true for manhwa, manhua and webtoon,
false otherwise, so the reader scrolls those vertically. Nothing extra is fetched for it.

## Filters and retries, 2026-11-09

The live `/browse` Flight payload supplies 38 genres, 1,372 tags, seven types, six statuses,
four content ratings, four demographics and 41 languages. Advanced search reads these facets
from one session-memoized request, following merged FlameComics' option mapping and HiveToons'
promise pattern. Settings retain the known language/type/rating choices; Doujinshi is now
included in the type defaults. Genre and tag ids use the same percent encoding as details.
Tags use a native tri-state list rather than comma-separated fields.

The live browse client writes `langs`, not `lang`. Status uses `releasing` (displayed as
Ongoing), `unknown` and `upcoming`; demographics use the site's capitalized values. Two filtered
requests returned HTTP 403 here, so corrected result membership still needs a device check.
Request routing and inclusion/exclusion parameters are covered offline. Clearing a per-search
language/type/rating selection sends no constraint instead of restoring the setting.

A rejected taxonomy or shared home request clears its memo and propagates the original error,
allowing the next attempt to retry. Concurrent taxonomy requests still share one promise;
Cloudflare completion and settings changes reset both memos. No TTL or persisted taxonomy is
introduced.

## Chapters and links, 2026-11-09

The site's `numReal: 0` marks internal counters for notices, not chapter numbers. Null numbers
are retained too. These entries now use unknown chapter number `-1`, preserve their labels and
receive a sorting index from the site's anchored group order. Numbered chapters retain their
real numbers, including zero and decimals, and `vol` is kept when supplied. Native ordering of
unnumbered entries remains unverified on this machine.

Deduplicate Chapters defaults off. When enabled, it keeps the first site-ranked variant per
group and language, preserving separate specials, parts and volumes. The captured Passion list
has 1,395 English uploads, or 176 entries with deduplication, including all seven unnumbered
notices/specials in both modes. Chapter ids remain `/chapter/<s>/<id>`.

Alternative titles come from the JSON-LD array as well as the header. Passion now retains all
eight aliases. Pasted series links accept numeric paths, trailing slashes and query/fragment
suffixes; pasted chapter links resolve the series link on that page. Canonical series ids are
returned for pasted links, while existing saved ids remain unchanged. Failed link requests
propagate rather than falling through into a title search.

## Discover lists, 2026-11-09

Binge, Trending, Top Rated, Bookmarked, Hidden Gems, Most Talked About and Rising now fetch their
own `/discover/<section>` listing, following merged MangaFire's parameterized section handler.
Each live listing returned 60 cards, compared with 16 in the corresponding home preview. Both
`/discover/trending` and `?page=2` returned the same list with no next-page link, so no extra pages
are invented. Paging metadata is emitted only if the document supplies a next-page link.
Popular Updates and Latest Releases keep the shared home response because the site provides no
full listing link for those rows. A refresh now costs seven ranking requests plus one shared
home request and a session-memoized taxonomy request, with no per-title requests. Alpha.12 replaced
this: a refresh is one home request.

## Verification for alpha.11

All offline repository gates and eight YaoiMe regression tests passed. The generated live suite
passed initialise and sorting; filtered browse returned HTTP 403, blocking the dependent details,
chapter-list and reader checks. Direct public-page checks independently verified the taxonomy,
all seven ranking lists and Passion's aliases/chapter variants. Name chapter 5461557's reader
manifest also decrypted to 35 pages using the script key of that time, which the site has since removed. This is not a device pass: the
tri-state list, clearing selections, View More and unnumbered chapter ordering need iPhone testing.
