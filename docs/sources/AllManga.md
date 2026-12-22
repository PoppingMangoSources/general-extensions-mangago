---
title: AllManga
type: subsystem
created: 2026-12-22
updated: 2026-12-22
sources:
  - code: src/AllManga/
  - code: test/unit/AllManga.test.ts
  - ext: https://mkissa.to
verified_at: pending
---

The source is merged in inkdex; this copy is its `0.9/stable` version plus the fixes below,
published here so they can be tried on a device before they go upstream. Everything here was
checked against the live site on 2026-12-22, from this machine, not on a device.

## Chapter pages

- Up to alpha.4 the reader loaded `mkissa.to/manga/{id}/chapter-{n}-sub` first. The site's server
  was not answering (522 on series pages), so a device waited 71 seconds and timed out
  (chapter 353 of `gyybhSytWofr4wyGp`). Cloudflare still served saved copies of `/manga`, `/` and
  `/robots.txt`, after about 20 seconds.
- `POST https://api.mkissa.net/api` with `chaptersForRead` returns the same servers and pages
  unsigned, with no page load, in under a second. `api.allanime.day` answers the same.
- When the API asks for a human check, `utils/webView.ts` loads the site's `/manga` page, routes
  inside it to the chapter and captures what the site decodes. In Chromium this took 3 to 5
  seconds; once the site's page met the check itself and passed it unaided, and once it showed one
  that needs a person, which the source reports as an error.

> ⚠️ `NEED_CAPTCHA` belongs to the IP address and does not clear by waiting: over one kept-open
> connection it came after 6 quick chapters and was still there 200 seconds later. This machine
> leaves from several addresses, so separate requests make it look as if it clears in seconds.
> Measure any limit over a single connection.

> ⚠️ Every query, lists included, can answer `Too many requests, please try again in N seconds.` as
> a 200 with `errors`. `makeRequest` waits that long and retries. The human check was only seen on
> chapters: lists and details still answered while it was up.

> ⚠️ A chapter lists several servers. `streamerId: "allanime"` is the site's own
> (`ytimgf.youtube-anime.com`) and was on every chapter sampled. `mangalife` heads were
> unreachable, 403 or 404, and `mangahub` paths 404, so the site's own server is taken first.
> `weebcent` has absolute urls that load.

## Titles and search

> ⚠️ The API matches tags exactly, case included: `format:adaptation` and `College life` find
> titles, `format adaptation` and `College Life` find none. A tag's id is therefore its encoded name.

- `lastChapterDate` is in UTC with months counted from zero.
- `type` is empty on about a quarter of titles, so the `format:long_strip` tag also marks a webtoon.
- `isAdult` was empty on almost every title, so the rating still comes from genres.
- `pageInfo.total` is capped (2000 on broad searches), so paging uses a full page as its signal.
