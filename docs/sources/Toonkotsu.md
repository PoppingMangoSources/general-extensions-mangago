---
title: Toonkotsu
type: subsystem
created: 2026-11-02
updated: 2026-12-30
sources:
  - code: src/Toonkotsu/
  - code: test/unit/Toonkotsu.test.ts
  - code: test/unit/ToonkotsuForms.test.ts
  - ext: https://toonkotsu.com
verified_at: pending
---

# Toonkotsu

The site was rebuilt in December 2026: a Next.js front end over a plain JSON API, with no reader
crypto. The facts below come from a browser capture of the new site and from `npm test` on
2026-12-12, which passes Cloudflare through FlareSolverr: every home row, search, a ranked list's
second page, Blue Lock's details, 572 chapters and the newest chapter's 19 page URLs. A plain
`curl` from the sandbox gets the 403 challenge.

## Ids

- Titles are `w` plus eight characters (`wd84ze5xk`). The previous site's five-character ids
  redirect from `/title/{id}` to `/manga/{new id}`. `resolveId` follows that once per id, and the
  details and chapter calls return the current id, as MangaDex does for its legacy ids, so a
  library entry moves onto it without a migration.
- Chapter ids are `{title}~x~{upload}~ch{number}`. The app rejects `~` in an id, so it is stored
  as `:` and swapped back for requests. A chapter id from the previous site has no `~`; opening
  one asks for a chapter list refresh.

## Endpoints

- `/api/browse` answers 36 cards a page with `page` and `pages` counting from zero. It takes
  `rating` (four site ratings), `origin` (`ja,ko,zh,en`), `tags`/`without` by name, `mode=any`,
  `btags`/`bwithout` by detailed tag id with `bweight` (0 Defining to 3 Incidental) and
  `bspoil=1` for included ones, `by` as the creator slug, `ch` as `min-max`, `year` or
  `from`/`to`, `score`, `updated`/`added` in days, `letter` (lowercase, `0` for #),
  `publisher`, `sort` and `dir=asc`, which reverses the sort's natural order. The site's own
  serializer (December 2026 bundle) has no exclusion mode: `without` always drops a title with
  any one of them, so the search offers an include mode only.
- The sort menu pairs each sort with its reversed label from the site (Most Read and Least
  Read, Title A to Z and Z to A); an id ending `-reversed` sends `dir=asc`. Every pair returned
  a different first page live on 2026-12-12; Oldest First opens on recent titles, which is the
  site's answer to `sort=year&dir=asc`.
- `/api/home/popular?period=`, `/api/top?kind=&page=` and `/api/most-viewed?days=` are the
  rankings. Only `top` pages. They do not filter by rating, so cards are filtered here.
- Browse and ranking cards carry a chapter count (`chapters: 393` for Black Clover) and no
  latest chapter (live, 2026-12-12). Every card row and search page asks
  `/api/updates?ids=…&langs=en` once for the newest chapters (`{ mangaId, chapterId, label:
  "Ch. 7", title, date }`), so subtitles read `Ch. 393 • ★ 7.5`; a count shows only for a title
  with no English chapter. The updates name no group, so Updated This Week shows the chapter
  alone; `/api/latest` chapters carry `groups`, so Latest Titles reads `Ch. 28 • Timeless Toons`.
- A label is `Ch. 5.3`: its number is the first run of digits, not of digits and dots, which
  matched the "." of "Ch." until alpha.33.
- A group's own release is credited `Name (Official)`; chapters and rows show `Name ✓`, and the
  block list still matches the bare name.
- `/api/chapters/{id}` lists every upload with `pages`, `groups`, `alt` and `numbersReset`,
  oldest first (live, 2026-12-12). `parseChapters` numbers `sortingIndex` from the oldest and
  returns the list newest first. The reader takes its page count from there.
- With `numbersReset`, a chapter number repeats in each volume. The app groups uploads by
  `chapNum` alone, so every volume above the lowest one using a number gets it as a decimal
  suffix (`1.002`), as the README describes; a chapter with no volume counts as the newest.
- The home page's own rows link to the browse queries the sections use, such as
  `status=completed&ch=-30&sort=rating` for Short Reads; two rows sorted by rating can open on
  the same titles.
- Detailed tags have no endpoint. Each kind's page `/tags/{id}-{slug}` shows them as chips with
  `data-baka-link` and `data-rated` (1 suggestive, 2 adult); the settings read a kind when it is
  opened.

> ⚠️ A kind's page must hold its chips as a `TriStateSelectSection` (search) or `SelectSection`
> (settings). A `TriStateSelectRow` or `SelectRow` there is itself a link, so until alpha.34 a
> kind opened a page with one "0 items" row, and that row opened the chips. Both sections edit
> their `value` in place and call the handler with no argument, so the handler reads the object
> it passed in.

- Include Mode is the site's own: its December 2026 bundle sends `mode=any` only when more than
  one genre or detailed tag is included. The search sends it whenever Any is picked, which
  matches with a single tag.

## Title page

- `GET /manga/{id}?_rsc=1` with `rsc: 1` returns the React payload. A missing title is a 200
  error page with no card, which `parseMangaDetails` turns into an error.
- ⚠️ Since 2026-12-22 the site's pages (`/manga/`, `/tags/`, `/title/`) want the cookie
  `tkv=1`. Without it they answer 200 with a script that sets it and reloads, so every title
  failed to open. The API does not ask for it. It is sent through `cookies` so the stored
  Cloudflare cookie still goes along (`CookieStorageInterceptor` merges request cookies over
  its own). Confirmed working with the same request on the Aidoku source; not checked from
  the sandbox, which Cloudflare blocks.
- The title's card is the copy with an `authors` array; its state with `contentRating` appears
  twice and only one copy has `rank`. Editions, synopsis (a single-key `{ text }` node), detailed
  tags (`tags[0].spoiler`), the details list (`dt`/`dd`), "Also known as" and "Staff" lists and
  the related groups (`groups` beside `collections`) are found by shape, as in
  `test/unit/Toonkotsu.test.ts`.
- `tagNames` repeats a tag the site files in two groups.
- Staff ids are the site's author slug, so a tapped name fills the `author` search row with a
  value `by` accepts whether the app passes the id or the name.

## Pages

- `/api/page/{chapter}/data/{index}` on the image host. A tall page is an SVG of base64 slices
  plus `<use>` copies shifted into the gaps; the copies are drawn first.
- `drawTallPage` decodes each slice with the app's `canvas_decodeImage`, copies its rows into one page
  and encodes that with `canvas_toDataURL`, one page at a time. The SDK does not declare these functions
  (see `references/platform.md` in the skill). The test build drew 374 pages on a phone, the slowest
  in 106 ms, without closing the app (2026-12-30).
- `readRowOrder` checks a small image before every page: on that phone the app reads rows bottom first
  and writes them top first, though its own comments say it reads top first.

> ⚠️ Never draw these pages with the app's `HTMLCanvasElement`. In Overgeared 349 from Qi Manga, 11 of 23
> pages are about 18 times taller than wide (ratio 0.05625, live 2026-12-30), so at 900 wide one
> uncompressed copy is about 58 MB. Every canvas draw call, `putImageData` included, returns a new
> copy of the whole canvas and nothing frees the old one. Until alpha.41 the app closed when chapters were
> read quickly, with no JavaScript error, which fits iOS closing it for memory. Alpha.42 drew in a
> WebView, as our Mana source does; the app starts a new one for each page, which others measured at
> about 700 ms.

- The site also serves `/data-saver/{index}`. A tall page is an SVG there too (live, 2026-12-30), so
  it does not avoid the drawing.
- A VPN user reported that Paperback could not resolve the signed CDN hostname for any page
  while the website still worked. The site reader adds `?r={attempt}` when retrying a page.
  Since Paperback handles downloads after the source returns the URLs, alpha.38 checks the
  first page with `HEAD` alongside the chapter list request. If the request fails or the CDN
  returns an error, both page URLs and hidden-upload counts use `?r=1`. Cloudflare challenges
  still go to Paperback. The redirect and retry need verification on the affected network.

## Forms

- Adult Titles (Browse Rows and Search, since alpha.37) sets the `rating` asked of `/api/browse`
  and the search form's default ratings: Same as Content Ratings (default), Safe & Suggestive,
  Up to Erotica or Up to Pornographic. Ranking and list rows flag a card only as `adult`, so they
  keep following Content Ratings.
- Hidden Uploads (off by default, since alpha.37) adds each chapter's `also` ids the list leaves
  out, credited "Hidden Upload" with the listed chapter's number. The site's title payload
  carries `also` on every chapter (captured December 2026). Their page count is not in the list:
  `countPages` asks the image host with HEAD requests, starting at the listed upload's count;
  a 404 for page 0 means the upload is no longer stored. The interceptor leaves the bodiless HEAD
  answers alone.

- Since alpha.36 the default order puts the platform spotlight fourth and the genre spotlight
  sixth, around New and Popular Right Now. A dragged order is saved whole and keeps its places.
- The Platform Spotlight defaults to Show as Chips (since alpha.35) and the Genre Spotlight to
  Rotate Daily. A choice is saved only when picked, so installs that never picked one follow
  the default.

> ⚠️ Genre, publisher and group names are not valid ids (`Award Winning`, `〇〇 Scans`), and
> 1.0.0-alpha.31 crashed the settings and the search form on them. Every such id is `toId(name)`
> and is decoded on change; the spotlights still read the bare names alpha.31 saved.
> `test/unit/ToonkotsuForms.test.ts` walks both forms with `test/unit/helpers/ids.ts`, and a live
> probe on 2026-12-12 found no refused id with the site's real lists.

- An empty list (a tag group the site does not answer) must still give `maxItemCount` 1: the SDK
  throws on 0 when the list is opened.
- Settings group Erotica and Pornographic under Adult (alpha.39). Advanced Search keeps all
  four site ratings. Existing selections in `toonkotsu_shown_ratings` retain their exact values
  until edited. Selecting Adult saves both ratings. Safe and Suggestive remain the defaults.
- Blocked scanlation groups pick from `/api/groups` (`{ groups: [{ name }] }`); a saved name the
  site no longer lists stays in the list so it can be cleared.

## Home rows

> ⚠️ The previous site's version saved its section order and hidden sections under
> `toonkotsu_section_order` and `toonkotsu_hidden_sections`, and five of its ids (`most-read`,
> `recently-added`, `latest`, `completed`, `genres`) name new rows. Reading those keys lifted
> the five to the top of the home page, so the new layout uses its own keys
> (`test/unit/ToonkotsuHome.test.ts`). Alpha.33 changed the default order and moved the saved
> order to `toonkotsu_home_layout`, so an order saved under `toonkotsu_home_order` cannot hide it;
> hidden rows stay in `toonkotsu_hidden_home_sections`.

## Device checks still owed

- Two chapters of Overgeared from Tappytoon (149 and 150) read quickly in a row do not close the app
  with alpha.43 itself; the test build with the same drawing code passed.
- An old library entry opens, moves onto its new id and keeps its chapter list.
- The detailed tag lists load when opened (`formDidAppear` then `reloadForm`), with the chips on
  that page.
- Tapping a staff name fills the Author or Artist row.
- Settings and the search form open with no id error, and the tag pills cycle include, exclude
  and off.
