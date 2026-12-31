---
title: AllManga
type: subsystem
created: 2026-12-22
updated: 2026-12-31
sources:
  - code: src/AllManga/
  - code: test/unit/AllManga.test.ts
  - ext: https://mkissa.to
verified_at: pending
---

The source is merged in inkdex; this copy is its `0.9/stable` version plus the fixes below,
in the shape of inkdex's December 2026 guide. Everything here was checked against the live site on
2026-12-22 and 2026-12-30, from this machine, not on a device.

## Chapter pages

- Up to alpha.4 the reader loaded `mkissa.to/manga/{id}/chapter-{n}-sub` first. The site's server
  was not answering (522 on series pages), so a device waited 71 seconds and timed out
  (chapter 353 of `gyybhSytWofr4wyGp`). Cloudflare still served saved copies of `/manga`, `/` and
  `/robots.txt`, after about 20 seconds.
- `POST https://api.mkissa.net/api` with `chaptersForRead` returns the same servers and pages
  unsigned, with no page load, in under a second. `api.allanime.day` answers the same.
- When the API asks for a human check, `utils.ts` loads the site's `/manga` page, routes inside it to
  the chapter and captures what the site decodes. In Chromium this took 3 to 5 seconds. The site's
  page sometimes meets the check itself: it can pass unaided, or need a person, which the source
  reports as an error after 20 seconds.
- `executeInWebView` takes HTML, not an address. When the app's own request for `/manga` fails, the
  web view gets an empty page on the site's address that fetches `/manga` and writes it into itself
  with `document.write`, which keeps the capture in place. Chapter 341 opened this way with 20 pages.
- The page keeps a clean `JSON.parse` in two ways: a window property with a changing name, and a new
  iframe while it boots. The script takes the property when it finds the name, and hides the window
  of iframes made while the page is loading, which is all the fallback has.

> ⚠️ `NEED_CAPTCHA` belongs to the IP address and does not clear by waiting: over one kept-open
> connection it came after 6 quick chapters and was still there 200 seconds later. On 2026-12-30 it came on
> chapter 2, and five retries over 25 seconds did not clear it. This machine
> leaves from several addresses, so separate requests make it look as if it clears in seconds.
> Measure any limit over a single connection.

> ⚠️ Every query, lists included, can answer `Too many requests, please try again in N seconds.` as
> a 200 with `errors`. `makeRequest` waits that long and retries. The human check was only seen on
> chapters: lists and details still answered while it was up. A rejected query is a 400, whose message
> the interceptor adds to its error.

> ⚠️ The rate limiter did nothing until alpha.10: it and the interceptor were both registered as `"main"`, and the
> second registration removes the first. It now has its own ID and allows 10 requests a second, so the 9
> requests of Discover never wait. On 2026-12-31 the API answered 18 small queries within a second.

> ⚠️ A chapter lists several servers. `streamerId: "allanime"` is the site's own
> (`ytimgf.youtube-anime.com`) and was on every chapter sampled. `mangalife` heads were
> unreachable, 403 or 404, and `mangahub` paths 404, so the site's own server is taken first.
> `weebcent` has absolute urls that load.

## Discover

- The owner chose the order: Popular All Time, then Daily, Weekly and Monthly chips, and Most Boosted
  under Browse Tags. Opening the page is 9 requests, one for each row that lists titles or tags. The
  popular chips and Genres send none until they are tapped, and a tap sends one.
- Trending is `queryLatestPageStatus`, which is what the website's own Trending tab asks for. It takes
  its search as a variable: an inline `type: "manga"` is rejected. It can repeat a title between pages.
- Most Saved and Most Boosted are `siteRankSlot: "bookmarked"` and `"boostedMonthly"`. An unknown slot is
  ignored without an error, so the row fills with something else. `"weekly"` is nearly the same list as
  Popular This Week.
- The anime row counts seasons by quarter, like the website, so winter starts in January.
- `lastChapterInfo` is the last chapter uploaded, often an old one, so cards show the total instead.

- Browse Tags is `queryTags`, as on the website, which swaps the tags every so often. A tapped tag opens
  `queryListForTag`, also as on the website. Searching by tag name is not the same list: Gay Uke has 39
  titles there and 3 in the search. A title, another sort or any filter goes back to the search.

> ⚠️ `queryTags` answers with no tags at all, and no error, when `slug` is not in the query.

> ⚠️ `queryListForTag` is empty for names with a slash or hyphen, such as `Chef/s`, and so is the website
> ("No titles found"). Those are searched by name, which works. Magazines are never found as tags, only by
> the `magazine` field.

## Title pages

- Related titles need a second request, `mangasWithIds`, sent only when a title has relations, an author or genres. It ignores the adult setting (the website's own switch only hides `isAdult` titles, so smut and yaoi stay in lists) and returns
  titles without chapters or covers, so the parser drops those. `doujinshi` relations are left out:
  One Piece has 103 related titles, and 47 without them. One title can be listed under two relations.
- `authors` matches whole names exactly as the site spells them: `Oda Eiichiro` finds titles,
  `Eiichiro Oda` and `oda eiichiro` find none. An empty list returns every title.
- You May Also Like is the website's search for titles that share every genre, sent in the same request.
  Titles with many genres have none, on the website too: Global Awakening has 6, One Piece and
  Overgeared "No similar titles found".

## Titles and search

- The default sort is the site's own, `Top`. By latest update, `one piece` was buried under fan comics.
- `epRangeStart: 1` removes titles nobody has uploaded a chapter of, 12 of 60 on one search.
- Update Day is a range in seconds, `dateRangeStart` to `dateRangeEnd`, from the reader's midnight.

> ⚠️ The API matches tags exactly, case included: `format:adaptation` and `College life` find
> titles, `format adaptation` and `College Life` find none. A tag's id is therefore its encoded name.

- `lastChapterDate` is in UTC with months counted from zero.
- `type` is empty on about a quarter of titles, so the `format:long_strip` tag also marks a webtoon.
- `isAdult` was empty on almost every title, so the rating still comes from genres.
- `pageInfo.total` is capped (300 to 2600 on broad searches), so paging uses a full page as its signal.
- A manga id is 17 letters and digits, or 24 hexadecimal characters on newer titles. An id that does
  not exist answers `{"data":{"manga":null}}`, not an error.
- Empty `genres`, `excludeGenres`, `tags` and `excludeTags` lists return the same titles as `null`.
