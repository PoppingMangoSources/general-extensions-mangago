---
title: NovelArchive
type: subsystem
created: 2026-11-09
updated: 2026-12-31
sources:
  - code: src/NovelArchive/
  - code: test/unit/NovelArchive.test.ts
  - ext: https://novelarchive.st
  - ext: https://github.com/inkdex/general-extensions/pull/257
verified_at: 0228f31e
---

# NovelArchive

Live API and client JavaScript inspected on 2026-11-09, with the contract additions below taken from
our Aidoku source's later captures. Rewritten on 2026-12-30 (alpha.64) to inkdex's December 2026 guide.

## Live contract

| Feature           | Contract                                                                                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain            | `.cc` redirects to `.st`; accept pasted novel/reader URLs on either domain.                                                                                                                                       |
| Browse and search | `GET /api/novels`, `page`, `per_page=30`, `search`, `fuzzy=1`; use `pagination.has_next` before local filtering.                                                                                                  |
| Sort              | `recent`, `popular`, `rating`, `chapters`.                                                                                                                                                                        |
| Status            | `all`, `ongoing`, `completed`, `hiatus`.                                                                                                                                                                          |
| Genres            | `/api/novels/genres`; lower-case `value`, display `label`; comma-separated `genres_include` and `genres_exclude`; `genre_match=any` means OR, omitted means AND.                                                  |
| Feeds             | `/api/novels/trending?limit=50`, `/api/novels/recently-updated?limit=50`, `/api/novels/editors-choice?limit=50`; feeds are unpaged, while Top Rated and Recently Added use the library endpoint.                  |
| Details           | `/api/novels/<id>`; aliases in `associated_names`, five-point `rating`, comma-separated `genres`.                                                                                                                 |
| Related           | `/api/novels/<id>/related`: `type` is `related` or `volumes` (one novel split over several entries), `novels` have the list shape. The site titles the row "Related Novels" or "Related", and hides an empty one. |
| Native chapters   | `chapter_names` in detail payload; endpoint IDs are **1-based positions**, independent of printed numbering. The site's `novel-page.js` falls back to `total_chapters` when names are absent.                     |
| Sources           | `/api/novels/source-list` names the source sites; `source=<id>` filters the library to one.                                                                                                                       |
| Mirror chapters   | `/api/novels/<id>/sources`, then `/sources/<source>/chapters`; each entry supplies `number` and `title`.                                                                                                          |
| Native reader     | `/api/novels/<id>/chapters/<position>?prefetch=1`, text in `chapter.content`; prefetch avoids resending the full novel chapter-name array.                                                                        |
| Mirror reader     | `/api/novels/<id>/sources/<source>/chapters/<number>`, HTML in `content_html`.                                                                                                                                    |

Keep manga IDs and native chapter IDs unchanged. Mirror IDs remain `<source>:<number>`.
The array position is the native API's actual addressing contract, so the general prohibition
on inventing positional chapter IDs does not apply here.

The API answers `ratelimit-policy: 900;w=300` (900 requests per 5 minutes); ours allows 750. Site pages and
one API response saved in July 2026 on `.cc` match the table. Two fields come from them: a missing
`release_status` falls back to `ongoing`, and views are in `views_number`.

## Verified traps and fixes

- **The rate limiter did nothing until alpha.71.** It and the interceptor were both registered as `"main"`, and
  the second registration removes the first. It now has its own ID, so its 20 requests per 8 seconds apply.
  `/api/novels/<id>/cover` has no file extension, so `ignoreImages` misses it and a page of 30 covers would wait: the
  limiter lets covers through itself.
- **Latest-release labels and native reader IDs are distinct.** Listing responses usually omit
  `chapter_names` but supply `latest_release`. Parse an explicit `Chapter N` or `Ch. N` into
  `Ch. N` on cards, preferring it to the total. If it says `Unknown` or `9 hours ago`, keep
  `N Chapters` rather than invent a chapter number. These site-supplied release labels can be stale:
  Two Worlds returned `total_chapters: "3"` and `latest_release: "Chapter 134 ..."`; native
  chapter 3 returned HTTP 200 but chapter 134 returned 404. The Extra's Odyssey had
  `total_chapters: "226"` and stale `latest_release: "Chapter 3 ..."`. Keep update links
  addressed by native 1-based position, never by the displayed release number. No per-card
  detail requests.
- **Unequal versions must sort by chapter number.** Sorting each source's local index interleaves
  native `[1, 2]` and mirror `[100, 101]` as `[1, 100, 2, 101]`. Sort the combined chapters by
  `chapNum`, retaining IDs and version labels.
- **Genre ID encoding must round-trip punctuation.** Live genres include `bl (boys' love)` and
  `r*pe`. `encodeURIComponent` leaves apostrophes and asterisks unchanged; replacing them with
  hyphens silently changes the API filter. Percent-encode those characters instead. Existing
  novel and chapter identifiers in sampled responses are unchanged.
- **Defaults are fallbacks.** Explicit search genres replace the stored defaults; an explicit
  empty object clears them. A genre tapped on Discover drops the included defaults and keeps the hidden ones.
  Apply visibility settings to every Discover feed; a pasted link opens its novel whatever they hide.
  Filter metadata uses no undefined-valued entries, and local filtering does not change paging.
- **The genre-match control already works.** SDK alpha.94 `SelectSection` mutates its supplied
  array in place. No extra callback is needed. A test invokes the real SDK-generated selector.
- **The taxonomy is requested each time.** It used to be a session memo, which celarye no longer
  wants in a source.
- **Feeds ignore `genres_exclude`**, so genre and adult settings are applied to them locally.
- **`/sources` can hang for about 30 seconds and then answer 504.** The error reaches the reader, as the
  guide asks, so a novel whose mirror list is down shows that error instead of its native chapters.
- **Do not discard late mirrors.** Removed the eight-second race and broad failure-to-empty
  catches. Failed source requests now remain visible instead of silently losing versions.
- **Mirror illustrations need absolute URLs.** Ghost Story mirror chapter 1 returns a root-relative
  `/api/novels/.../img/...jpg`. Resolve relative image URLs before XML serialization; preserve
  existing absolute and inline image schemes and allow image-only chapters.
- **Mojibake repair is necessary.** The same live mirror contains UTF-8 decoded as Latin-1.
  Preserve genuine Unicode and invalid Latin-1 runs; `repairEncoding` in `parsers.ts` is needed.
- **HTTP 200 can contain an upstream challenge.** LOTM native chapter 1438 contains the novel title,
  a chapter heading, then `Security Check Required` and `Please complete the security check`.
  Reject this known placeholder with a useful message; it is not a Paperback Cloudflare response.
- **A copy can say only that it wasn't found.** The site counts text under 60 characters with "not found"
  or "does not exist" as missing, and so does `toXhtml`, unless the chapter has images.
- **Empty markup is empty content.** Reject blank mirror paragraphs before opening the reader;
  normalize void elements and entities to XML-valid namespaced XHTML.
- **Covers fall back to `/api/novels/<id>/cover`** when a record has no `cover_url`, so the bridge never
  gets an empty image. A record without an id or title is an error, as inkdex's guide asks.

## Shape

`network.ts` has one `makeRequest` and the exported rate limiter (20 requests per 8 seconds, set for this
site), cookie storage and interceptor. Since alpha.71 the interceptor throws for a challenge or a failed status, covers
included, and a challenge opens the address that failed instead of the home page (inkdex's guide of 2026-12-31). `parsers.ts` functions take a response body only. `forms.ts` holds
both forms and the setting accessors; the state keys are unchanged, so readers keep their settings. The
update probe, the genre memo and `utils.ts` are gone. `node scripts/check-sources.mjs --submission
NovelArchive` passes.

The home order is the owner's, not the site's: Trending, Top Rated, Recently Added, Latest Updates,
Editor's Choice, Genres (alpha.65). Trending cards show the rating and author, Editor's Choice the rating
and views. **Hide MTL** (off by default) hides novels and chapters with MTL in their title, as our Aidoku source
does, unless the search itself says MTL. The site has no favicon, so the icon is its logo trimmed onto its
own background colour. The site sends statuses in lower case; the title page shows them with a capital.

Compared on 2026-12-30 with our merged Aidoku source and with Mana's. From Aidoku came the Source
filter, genre ids that keep their punctuation, pasted reader links with their parameters in any order,
Hide MTL, and leaving out an `Unknown` author. Entity decoding and "show more" stripping were removed: none
of 200 sampled descriptions needed them. Not brought over, since other contributors added them there
later: hiding watermarks and choosing chapter sources.

Restored in alpha.65 after `npm run compare -- NovelArchive 4ea741d0` against the version before the
rewrite: the chapter title above the text, `Chap`/`Episode`/bare-number chapter names, comma numbers in
the latest release, clean alternative titles, the text `views` fallback, `//` and relative image links,
and upper case genre id codes (saved default genres use them). Novel ids can be
UUIDs with hyphens. Changed on purpose: names without a number lose their leading colon, `Unknown` authors
are hidden, and the title page shows the number of ratings without repeating the rating.

Compared again for alpha.66 with our merged Aidoku source and the NovelArchive source in Mana-Core/Books.
**Hide Adult Novels is on by default** (owner's call), and one search can turn it off, as on the site and in
both others. Because of that default, a pasted link no longer hides an adult novel: it would return nothing
for everyone who never opened the settings. Taken over: the larger of `chapter_names` and `total_chapters`
(Aidoku), and copies that only say "not found" (Mana). Left out: skipping a failed or slow mirror, since the
guide lets errors through; falling back to another copy, since every copy is already listed as a version; and
the chapter source setting, since the app picks between versions itself.

Alpha.67 adds what types alpha.95 can show. **Related novels** are a section under the description, from the
endpoint the site's title page uses (its code was saved on 2026-12-30; neither Aidoku's nor Mana's source has
them). They follow Hide Adult, Hide MTL and the excluded default genres, because the app gets no rating for
these items: 7 of the 12 related to LOTM have an adult genre. Included default genres do not narrow them. The title
page also lists Chapters, Views, Ratings, Added and Updated. A failed `/related` fails the title page, as
inkdex's guide asks; the site itself ignores that failure. A pasted link requests only the novel.

Left out on purpose: `latest_release` (often "2 months ago", which a saved title would keep), `/chapter-stats`
(comments and likes per chapter, which the app has no place for), `editor_note` (empty on all 291 novels seen),
and `ai_generated`, a filter the server echoes but the site never sends, so its values are unknown.

Alpha.68 adds inkdex's badges, all the owner's choice: Novel, Light Novel, Web Novel, Fast, Aggregator and Good
translations. The site mixes official and machine
translations, which belongs in the PR description: the source's own is inkdex's one sentence again since alpha.70. Hide MTL knows a novel only by MTL in its title.
Alpha.69 splits the forms into `forms/search.ts` and `forms/settings.ts`, with no change for readers.

## Verification

Offline, alpha.71: types, lint, format, the source rules and the unit tests covering the rate limiter, related novels, title page details, subtitles, status, home
cards, Hide MTL, ids, mirror order, genre and source filters, visibility, pasted links, errors, blank readers, relative illustrations
and the security placeholder.

Live, alpha.61 (2026-11-09): the six default tests, all Discover sections, sorts, statuses, genre
matching, and native and mirror chapter 1 of LOTM (`69faadd3a5f4c7d1b734d49f`) and Ghost Story
(`6a162ec14f942c668d69a598`).

Unverified: alpha.67 against the live site, novels with fewer names than chapters (Cloudflare refuses the cloud sandbox outright, in a browser
too) and anything on a device.

## Title page details, 2026-11-22

Since types alpha.95 the app shows `additionalInfo` to readers on the title page, sorted by label. `Ratings` is
the number of ratings; the rating itself has its own field.

On 2026-12-30 GitHub's runners met the Cloudflare challenge too, and FlareSolverr timed out on it, so CI cannot
run the live tests. Read through a hosted fetcher, `/related` answered 200 with `type: related` and 12 novels
for a popular novel and for one with 22 views, and that novel's live details parsed correctly.
