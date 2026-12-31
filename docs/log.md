# Wiki log

- 2026-11-02: wiki started. Pages for Toonkotsu, YaoiMe, source checks and upstream sync, from the
  toolchain read-through, 45 inkdex PR reviews and the first calibration of `check-sources.mjs`.
- 2026-11-02: source checks updated for commit metadata enforcement, automatic hook setup,
  shared validation before publishing and Stop-hook error handling; verified at `f3d531a`.
- 2026-11-03: Chikari page added for the unified listing/home/taxonomy API, separate novel
  reader routes and migration regression coverage, verified against public responses and captures.
- 2026-11-03: Chikari scanlator versions, seeded Random and Complete & Bingeable sections added;
  documented the explicit-scan fallback guard and section-visibility migration.
- 2026-11-03: Chikari novel reader corrected to preserve inline HTML emphasis while serializing
  valid XHTML, verified against This Game Is Too Realistic chapter 1600 on the site and API.
- 2026-11-03: BunManga canonical reader paths, ManhuaHot failover, catalog/paging differences and
  password locks documented, with live mirror reading and outage tests.
- 2026-11-03: XCOMIC edition merging and deduplication compared against Aidoku, Keiyoushi and
  Mana, with complete-list and stable-id regression coverage and live merged chapter reading.
- 2026-11-03: XCOMIC per-card merge-setting reads replaced with a per-page snapshot after a
  Discover slowdown report; added merged-chapter edition/team inclusion and exclusion filters.
- 2026-11-04: XCOMIC Latest now checks work-level genres/formats from the same response;
  square team labels omit edition ids and detail tags use resolved names. Unit and live checks passed.
- 2026-11-04: MGRead and Swarm pages added for public feeds, paging, filters and readers;
  LikeManga's final release archived on the existing dead-sources branch.
- 2026-11-04: Chapter-first, two-fact listing subtitles and compact hero metrics standardized
  for MGRead, Swarm and Chikari; YaoiMe coverless cards and sparse search metadata corrected.
- 2026-11-04: Complete attribution settings, hooks, checks, workflows and wiki synchronized
  between working and stable branches. Historical stable sync attribution removed while
  preserving its source tree and upstream merge parent; future syncs retain validation workflows.
- 2026-11-04: Swarm totals changed to full Chapters/type labels with canonical type casing;
  unknown generic labels omitted. One per uploader is now the default, selecting by site rank
  then numbered copy while preserving explicit settings and separate languages.
- 2026-11-05: Ranobes verification detection narrowed to the observed protection response.
  Sequential chapter requests replace the shared crawl cache. Added offline coverage for the
  cookie handoff, chapter refresh, cover URLs, and novel reader images.
- 2026-11-05: Restored Ranobes to one request per second after the iPhone log showed
  verification interrupting the faster chapter crawl.
- 2026-11-07: Ranobes opens the challenged host's homepage for browser verification,
  following MangaFire and Kitty's XNovel. Native completion remains unverified.
- 2026-11-07: ValirScans recognizes the current reader props with `kind` before `chapter`,
  fixing missing chapter data while preserving the reader's access flags.
- 2026-11-07: MangaHere uses the verified mobile roll reader, upgrades HTTP image URLs,
  and waits through the SDK when retrying dropped connections.
- 2026-11-07: Added the Most Popular heading and subtitle above ValirScans' featured carousel.
- 2026-11-07: Toolchain moved to 1.0.0-alpha.94. platform.md records the alpha.93 managed-collection
  rework, `MangaInfo.isWebtoon`, and the URL and test-VM cookie `=` fixes; seven sources set
  `isWebtoon` from their site's own type field.
- 2026-11-08: ValirScans' top carousel now uses the site's Trending catalogue and keeps that
  sort through View More pagination, with a Trending heading and subtitle.
- 2026-11-08: MangaHome and MangaTown upgrade scraped and saved HTTP URLs to HTTPS,
  including MangaHome's legacy reader output, after iOS transport security failures.

- 2026-11-09: YaoiMe alpha.11 aligns live language/filter values, adds tri-state tags and full ranking lists, preserves real/unnumbered chapter metadata, adds optional deduplication, resolves pasted links and retries rejected memos. See [YaoiMe](sources/YaoiMe.md).

## 2026-11-09: NovelArchive audit

Documented the current API, native and mirror IDs, genre/default filtering, reader traps and verified source audit in [NovelArchive](sources/NovelArchive.md).

NovelArchive naming clarification: use `parseNovelList` and `filterNovelList` for the novels-only catalog; retain SDK method names and framework-required form classes.

- 2026-11-12: ReiManga alpha.5 reads packed WebP manifests and extracts image byte ranges.
  Five live chapter payloads parsed; CDN HTTP 403 and native reader verification remain
  documented in [ReiManga](sources/ReiManga.md).

- 2026-11-12: RinkoComics decodes canvas page lists, RokariComics skips the repeated
  chapter-list lookup for integer chapters, and VyManga refreshes expiring outbound links.
  Recorded the ValirScans device 404 that could not be reproduced and the corresponding
  Mana reader checks. Device rendering remains unverified.
- 2026-11-12: Completed the reader comparison across the 29-source catalogue.
  RokariComics and NovelCool preserve existing image URL escapes; fixed-input regressions
  cover encoded paths and signature values. See [reader audit](operations/reader-audit.md).

- 2026-11-21: Updated Cocomic and RinkoComics for their redesigned pages and
  requested Discover ordering. Recorded Today-tab behavior, novel XHTML, and
  the unresolved ReiManga external-reader handoff.
- 2026-11-22: Toolchain moved to 1.0.0-alpha.95. The test command now exits non-zero, can solve
  Cloudflare through FlareSolverr and marks Cloudflare failures; additionalInfo is shown on the
  title page, so NovelArchive and Ranobes use Title Case labels and a checker note
  flags lowercase keys. src/tests/suite.ts was regenerated from the new template.
- 2026-11-22: Inherited backlog (a spaced name or custom test file the base already had) is now a
  checker note, not a failure; LuaComic's title page label is Title Case.
- 2026-12-12: Toonkotsu's page rewritten for the rebuilt site: JSON API, legacy title id redirects,
  chapter id mapping and SVG page stitching; device checks still owed are listed.
- 2026-12-12: Toonkotsu's home rows moved to new setting keys; the previous version's saved order
  reordered them.
- 2026-12-12: Toonkotsu's forms: site names encoded as ids after alpha.31 crashed on them, the
  site's browse parameters and reversed sorts recorded, and the forms' id test named.
- 2026-12-12: Toonkotsu's cards: latest chapters from `/api/updates`, the old chapter-number
  regex, official groups shown with a check, and the alpha.33 ratings and home-order keys.
- 2026-12-12: Per-title reader: 13 sources set `MangaInfo.isWebtoon` from the site's own type row
  or format genre (alpha.95 has no left-to-right or right-to-left field); LuaComic, MGRead and
  MyReadingManga were behind Cloudflare here, and MangaHere and RokariComics name no type.
- 2026-12-12: The reader sweep reached LuaComic (theme badge, as Keiyoushi's HeanCms), MangaHere
  (Webtoons genre), TempleScan (always vertical, as Aidoku's) and RokariComics (Type row, as Aidoku's
  MangaThemesia); Rokari's genres moved to `.seriestugenre`. MGRead and MyReadingManga stay unset.
- 2026-12-12: MangaHere and RokariComics pages record the reader type sources, the Rokari genre selector and the MangaHere reader failure seen on both commits.
- 2026-12-12: Toonkotsu (alpha.34) puts each detailed tag kind's chips on its own page, in search and settings, and the wiki records that Include Mode is the site's own `mode=any`.
- 2026-12-12: Toonkotsu (alpha.35) shows the platform spotlight as chips by default.
- 2026-12-12: Toonkotsu (alpha.36) swaps the genre and platform spotlights in the default home order and explains Show Sections.
- 2026-12-12: Toonkotsu (alpha.37) adds the Adult Titles setting for search and browsed rows and the Hidden Uploads toggle.
- 2026-12-12: Toonkotsu (alpha.38) asks the image host for pages directly with `?r=1` when its CDN cannot be reached, as the site's reader retries.
- 2026-12-13: Toonkotsu (alpha.39) combines Erotica and Pornographic under Adult in Settings and keeps them separate in Advanced Search.
- 2026-12-21: VyManga (alpha.25) reads the site's redesign: cards with their latest chapter, Popular Manga from the home slides, details, volume chapters, genres and whole-slug ids.
- 2026-12-21: VyManga (alpha.26) adds Same Author/Artist and Recommendations to the title page, with the original title, the rating, views and followers.
- 2026-12-22: Toonkotsu (alpha.40) sends the `tkv=1` cookie the site's pages now want, so title details load again.
- 2026-12-22: AllManga (alpha.5, from inkdex's alpha.4) reads chapter pages from the API instead of the site's reader page, which times out.
- 2026-12-22: AllManga (alpha.6) lets the site's own page answer a human check, waits out rate limits on every request, finds tapped tags, reads times as UTC, and marks webtoons. The wiki's claim that the check clears in seconds was wrong and is corrected.
- 2026-12-28: TempleScan (alpha.34) follows the site to templecomic.com: chapters from its API, details, Featured and Latest Updates from the page as served, images with only a referer, and the removed site check dropped.
- 2026-12-28: TempleScan (alpha.35) follows the site's home order with One Shot, Staff Picks and Top Picks chips, reads novels, and needs a WebView only for comic pages.
- 2026-12-28: TempleScan (alpha.36) asks the site's images endpoint for comic pages, so it no longer uses a WebView, and adds genre, type and title options. A chosen status no longer hides novels.
- 2026-12-28: TempleScan (alpha.37) shows Novels above Top Picks.
- 2026-12-28: TempleScan (alpha.38) shows ratings on Trending and New Series.
- 2026-12-30: NovelArchive (alpha.64) is rewritten to inkdex's December 2026 guide, with the site's home order and a Source filter.
- 2026-12-30: The guides, source rules, `pr-branch.sh` and scaffolder follow inkdex's December 2026 guide, and the Inkdex Compliance workflow checks a submission branch.
- 2026-12-30: NovelArchive (alpha.65) returns to the owner's home order with ratings, authors and views on featured cards, shows the status with a capital, adds Hide MTL, has an icon that reads on light backgrounds, and gets back what the rewrite dropped.
- 2026-12-30: `npm run preview` saves a source's live covers and pages as one image, and `npm run check:rules` proves every source rule has a test that can fail.
- 2026-12-30: `npm run compare` prints what readers would see change between two versions of a source, and `review-source.sh` runs it.
- 2026-12-30: NovelArchive (alpha.66) hides adult novels by default with a switch per search, keeps hidden genres when a genre is tapped, opens pasted links whatever is hidden, lists chapters that have no name yet, and rejects copies that only say they weren't found.
- 2026-12-30: NovelArchive (alpha.67) shows related novels under the description, and chapters, views and dates on the title page.
- 2026-12-30: The source rules cover more of inkdex's guide (capabilities, rate limiter, file roles, classes, settings, descriptions) and no longer reject a space in `name` or `pt-BR`; `check:rules` also tests the guide's rules, and the guides follow the AI policy that lets a tool draft commit messages.
- 2026-12-30: `0.9/test` became the default branch. Workflows that call a site use FlareSolverr, the
  scheduled tests run daily, Registry Management is limited to inkdex, and `platform.md` is checked
  against the installed SDK.
- 2026-12-30: NovelArchive has inkdex's badges, the first source here with their package. A submission may add that
  package and nothing else to the package files.
- 2026-12-30: Deploys of `0.9/test` failed from the 19:19 dependency update until now: the newer linter flags the
  toolchain's `suite.ts`, which is ignored as inkdex does. The pre-push gate missed it because installing
  packages in a submission worktree ran inkdex's husky setup and changed `core.hooksPath` for the whole clone;
  `pr-branch.sh` now sets `HUSKY=0`, and `setup-git.mjs` saves a relative path that holds in every worktree.
- 2026-12-30: AllManga (alpha.7) moved to inkdex's December guide. The web view fetches the site's page itself when the app's request fails, waits up to 45 seconds plus the human check's own 20, and resized image links keep an existing query.
- 2026-12-30: AllManga (alpha.8) has the Aidoku source's home rows, sorts and filters, an author search, related titles and others by the author on the title page, and a human check page in its settings.
- 2026-12-30: AllManga (alpha.9) shows the popular ranges as chips, opens the site's own tag lists, lists similar titles, drops the human check page from its settings, and opens its home page with 9 requests instead of 12.
- 2026-12-30: Toonkotsu (alpha.41) draws tall pages one at a time, after reports that reading two chapters quickly closed the app.
- 2026-12-30: Toonkotsu (alpha.42) draws tall pages inside a WebView, because alpha.41 still ran out of memory on pages 18 times taller than wide.
- 2026-12-30: YaoiMe (alpha.12) reads chapters through the site's reader API, loads home in one request, stops covers and pages waiting in the request limit, and adds Title Language and Hidden Genres.
- 2026-12-30: Toonkotsu (alpha.43) draws tall pages with the app's own `canvas_decodeImage` and `canvas_toDataURL`, after a test build read the app's canvas code and drew 374 pages on a phone.
- 2026-12-31: The guides, source rules, scaffolder and self-review follow inkdex's guide of 2026-12-31: checks in the interceptor, an ID per interceptor, state functions, PascalCase names and tests without a hardcoded title.
- 2026-12-31: NovelArchive (alpha.71) and AllManga (alpha.10) follow it too, and their rate limiters work for the first time: each had the same ID as the interceptor registered after it.
- 2026-12-31: YaoiMe sorts and filters checked live: Relevance as the search default, the popularity
  direction, and the filters that take a single value.
- 2026-12-31: YaoiMe lists Relevance first always, after alpha.13 still opened on Recently Updated on a phone;
  the trap is a rule and a note, `sort-default`.
- 2026-12-31: YaoiMe's sorts use the site's names with ↓ and ↑. NovelArchive's submission was rebased for inkdex's
  test workflow of that day, which ignores Cloudflare failures; its six tests passed live through a browser.
