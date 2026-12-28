---
title: Temple Scan
type: subsystem
created: 2026-12-28
updated: 2026-12-28
sources:
  - code: src/TempleScan/
  - code: test/unit/TempleScan.test.ts
  - ext: https://templecomic.com
verified_at: dccf017e
---

## Move to templecomic.com (2026-12-28, alpha.34)

`templetoons.com` answers every page with a 301 to `templecomic.com`, and the site was rebuilt with
the move. Series and chapter slugs did not change, so saved titles, chapters and the `#paid` suffix
keep working. Checked against live pages:

| Need           | Where it is now                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Chapters       | `/api/comic/<slug>/chapters?take=200&direction=desc`, then `&cursor=<nextCursor>` while one is given      |
| Details        | the page as served: schema.org `ComicSeries`, `#series-synopsis-*`, and the `dl` list for the status      |
| Featured       | `section[aria-label="Featured series"] .swiper-slide`; the slide linking to `/subscriptions` is an advert |
| Latest Updates | the `article` cards under that heading; a paid row's hidden label starts with `, premium`                 |
| Catalog        | the `/comics` page's app data (321 series; `latest.name` is the newest chapter)                           |
| Comic pages    | `/api/chapter-images`, asked with the token in the reader page (below)                                    |

- An early access chapter has a `price` above 0 in the API.
- `alternateName` is an array now. It used to be one string, and an array passed to
  `decodeHTMLEntities` breaks the title page.
- The schema.org block cuts the synopsis short and leaves out the `+18` genre; both are on the page.
- Covers in the page go through `/_next/image?url=<original>`, a relative address the app rejects.
  The source returns the original, and puts the host before the site's own placeholder.
- An unknown slug gets an empty chapter list with a 200 from the API, so an empty list is an error.

## Home, chips and novels (2026-12-28, alpha.36)

The home page follows the site: Featured, Trending Series, One Shot, Latest Updates, New Series, Staff
Picks and Top Picks, with a Novels row added before Top Picks. One request for the home page serves all but
New Series and Novels.

- Trending (`{"dayRes":…,"weekRes":…,"mensualRes":…}`), Top Picks (`cards`, and `shelves` listing card
  positions for each chip) and the catalog are read from the `self.__next_f.push` scripts. They used
  to need a WebView; nothing does now.
- Ratings are not in the trending or new series rows. Each home section has its own
  `"details":{"<slug>":{"rating":…}}` list, and they differ in what else they hold, so all of them are
  merged. They covered every trending title and the 15 newest series; older ones show no rating.
- One Shot and Staff Picks are read from the cards under `one-shots-heading` and
  `staff-picks-heading`. Staff Picks held one title when checked.
- `/novels` listed one title, Wild Night (novel). Novels are not in the `/comics` catalog, so search
  reads both. Only the first page of `/novels` is read.
- A novel uses its bare slug like a comic: `/comic/<slug>` answers 308 to `/novel/<slug>`, chapters
  included, and the chapters API serves both. Its schema.org block is a `Book`.
- A novel chapter's text is `article.novel-prose` in the page as served.

## Comic pages (2026-12-28, alpha.36)

The served reader page holds `{"token":"…"}` in its app data. `/api/chapter-images?t=<token>` answers
`{ "images": [...] }` with signed addresses. This replaced running the reader in a WebView. A page
with no token has no pages to give, which the source reports as a possibly locked chapter.

> ⚠️ `nextChapterToken` sits beside it and belongs to another chapter: match the whole key.

## Search filters (2026-12-28, alpha.36)

- Comics are filtered here from the catalog (`status`, `tag_series`), and a series must have every
  chosen genre, as on the site. Some genre names in the catalog carry a trailing space.
- `/novels` rows have no status or genres, so those filters are sent to the site:
  `/novels?status=Dropped&tags=Romance&tags=Drama`. Filtering its rows here hid every novel.

## Headers

- Pages need the headers a browser sends when it opens one. Without them Cloudflare answers 403 with
  `cf-mitigated: challenge`, which goes to the app as its verification prompt. They are tied to the
  site's host, so a domain change has to update them too.
- ⚠️ Images take only the referer. With a browser's image headers (`Accept: image/…`,
  `Sec-Fetch-Dest: image`) curl got a 403 for covers and pages on both media hosts; without them, a 200. A page image with the old domain as referer is also refused.
- `media.templecomic.com` and `media.templetoons.com` serve the same files.

## The site's own check is gone

Until late December the site sent some visitors to `/challenge`, a Turnstile page of its own, and the
source passed it in a WebView. On 2026-12-28 `/challenge` and `/api/turnstile/verify` were 404 and the
page scripts no longer had the names the source recognised the check by, so that code was removed.
If it comes back, look at the last version that had it, alpha.33.

## Not verified here

The six baseline tests pass live from here since alpha.36. Covers, page images, the novel reader and the
Cloudflare prompt still need a check in the app.
