# Inkdex merge standards

What a source must look like to merge into `inkdex/general-extensions`. Every rule carries its
evidence: a PR number is a review comment on that inkdex PR, a commit hash is a maintainer change
on `upstream/0.9/stable`, **(niclim)** is the AGENTS.md niclimcy sent us, **(celarye)** inkdex's
lead, **(Seyden)** the Mana developer, **[policy]** inkdex `CONTRIBUTING.md` or the PR template,
**[platform]** `platform.md`, and **[check]** means `scripts/check-sources.mjs` enforces it.
`evidence.md` quotes the comments.

**[guide]** is inkdex's
[CONTRIBUTING.md](https://github.com/inkdex/extensions/blob/master/.github/CONTRIBUTING.md) as rewritten
in December 2026, with the revision of 2026-12-31 (`ef43871b`), which was on inkdex's
`docs/gen-contrib-impr` branch and not merged when we adopted it: check what `master` says before a
submission. Read it in full: its own text says to follow it over existing
code. Most merged sources predate it, and so do most of ours, so its checks print as notes until
`check-sources.mjs --submission` (which `pr-branch.sh` and the Inkdex Compliance workflow use) turns
them into failures.

When examples disagree, trust in this order: the live site's contract, that guide,
inkdex's `template-extensions`, current review comments, niclim's earlier guide, a recent maintainer rewrite (HiveToons `a3face6`, FlameComics `e424b7c`,
MangaFire `225a974`, Mangago `173bccd`, AllManga `c064615`), then older merged code. A merge
shows a patch was acceptable, not that every line around it is a standard; LNori's June review
(#230) still asked for a parser class, which niclim's later guide replaced.

## 1. Placement and metadata

- A site on a generic theme (Madara, MangaStream/MangaReader, …) belongs in that theme's inkdex
  repository on its shared base. Only unique sites belong here. **[policy]**
- `name`, the directory and the class are the website's name in PascalCase, without spaces or symbols
  (`https://ext-website.com` is `ExtWebsite`); the directory adds the TLD when two websites share a name
  (`ExtWebsiteCom`). **[guide] [check]** The guide asked for the website's own spacing for a few days in
  December 2026 and went back to what celarye asked on #186 (`Punk Records` to `PunkRecords`).
- The rest follows the website's branding as well, such as the titles of Discover sections and filters.
  **[guide]** An order or title the owner chose stays.
- The icon is the site's logo, a square PNG at `static/icon.png`, readable on light and dark, with no padding
  around it (celarye, #309). **[guide] [check]**
- `description`: `Extension that pulls content from <domain>.`, in the site's language (#156
  asked for French on a French site). **[guide] [check]** Keep it to
  that sentence (owner, 2026-12-30): what a reader should know about the site goes in the PR description.
- `language`: IETF tag, such as `en` or `pt-BR`, or `multi`; metadata only, so a multi-language source still needs
  a language setting. **[check]**
- `capabilities` is an array of `_PROVIDING` intents (#230), and each method the app calls through one
  needs it: `getSettingsForm` without `SETTINGS_FORM_PROVIDING` never runs. **[check]**
- `contentRating` is the rating that fits the majority of the site's content. **[guide]** MangaDex is
  `EVERYONE`; each title still carries its own rating.
- `developers` lists the active maintainers (celarye, #309): `[{ name: "Popmango", github: "https://github.com/PoppingMangoSources" }]`.
  A source nobody maintains names Inkdex, with its website and GitHub. **[guide] [check]**
- `badges` come from `@inkdex/extension-badges`, in the template's order (format, image quality, release
  speed, source, translation), or are `[]`. inkdex's `package.json` lacks the package until #309 merges, so
  `scripts/pr-branch.sh` adds it; the guide says to ask before adding a dependency **[guide]**. celarye asked
  for badges on #309 and said they can be skipped. `Simul` means an official simulpub: a fan site that is quick is `Fast` (#309).

## 2. Files

```
src/<Name>/
  pbconfig.ts   metadata, `satisfies ExtensionInfo`
  main.ts       the class and `export const <Name> = new <Name>Extension()` [check]
  models.ts     every type and constant, no logic; each DOMAIN/API_URL once [check]
  network.ts    the exported rate limiter and interceptors, and `makeRequest`
  parsers.ts    one function per response body
  forms.ts      forms, and a get and set function per setting
                (other saved values: next to the code that loads them)
  utils.ts      almost never: decryption, descrambling, a WebView script
  static/icon.png
src/tests/<Name>.ts   the generated baseline [check]
```

- `main.ts` is the class only (#244 "main.ts should be self contained and only have the extension
  class"); constants move to `models.ts` (#238 "why is this here? move to models.ts", #230, #246). **[check]** A
  table or pattern beside the only function that uses it drew no comment on #309, so an unexported one
  is a note.
- A file other than `pbconfig.ts` and `main.ts` may become a directory of the same name, only when
  it is too large to navigate. No other top-level names: `implementations/`, `services/` and
  `utils/` in merged sources are older. **[guide] [check]**
- The class `implements ExtensionImpl<typeof pbconfig>`, so TypeScript checks that every capability has its
  methods. **[guide] [check]**
- inkdex has no shared `src/utils/` (removed in #307), so a source that imports ours cannot be
  submitted as it is. **[check]**
- Every `.ts` file, the test included, starts with the REUSE header. Sources of ours that still
  have the GPL one are noted until they are next changed. **[guide] [check]** On an inkdex branch
  `reuse annotate --copyright "The Inkdex maintainers" --license AGPL-3.0-or-later FILE` adds it, JSON, images
  and generated files are listed in `REUSE.toml`, and `reuse lint` finds what is missing. External code keeps its own
  copyright and licence, which has to be compatible.

  ```ts
  // SPDX-FileCopyrightText: 2026 The Inkdex maintainers
  //
  // SPDX-License-Identifier: AGPL-3.0-or-later
  ```

## 3. Code shape

- `function` declarations (`parseX`, `getX`), as the guide's examples and the template write them;
  ours used arrow functions. Never mix the two in one file. **[guide] [check, note]**
- Only make a function when it is reused or the guide lists it. On #309 celarye asked whether the
  request helpers "can't these just be inline?". A helper used once is a note: inline it, or keep it
  because the caller would be harder to read. **[guide] [check, note]**
- `main.ts` builds the request, passes the body to a parser and adds what it already knows
  (`mangaId`, `sourceManga`, the page). It has no parsing, response checks or error handling, and a
  parser takes only the body, or also a value that changes how the body has to be read. A parser may
  read settings, through their get function in `forms.ts`. **[guide] [check]**
- Classes only where the framework needs them: `ExtensionImpl`, `PaperbackInterceptor`, SDK form
  subclasses (niclim). No `Api` class for plain GETs (#185, `e424b7c` deleted `FlameApi` and
  `FlameParser`), no classes of static methods calling free functions (celarye), no base classes
  for sharing helpers. **[check]**
- No request state on the instance: handlers run out of order and race (#185). No global `let`
  either (niclimcy on #298: "why have global variable tags here?"). **[check]**
- Inline wrappers that rename, unwrap, add `?? default` or delegate one call; no wrapper of a
  wrapper (#156); a constant or mapper used once is written at its use (#238). Delete dead code.
- One generic list parser returning one item shape; handlers switch on the item type at the call
  site (niclim; HiveToons merged with one `parseMangaList` replacing five mappers).
- Use `cheerio` for HTML (#156). `cheerio.Cheerio<AnyNode>`; never `any` **[check]**, no casts
  without a reason (#219 "why random typecast here?"), no `as DiscoverSectionItem` **[platform]**.
- Use `@paperback/types` directly; never re-export it (#156) **[check]**; build paths with its `URL`
  class (#156, #120).
- Default `query.metadata` once with a full object (#152).
- Errors propagate: only catch one to recover or to add information the user needs, never to return
  an empty result. A missing id or title throws; any other missing value is left out. **[guide]
  [check]**
- No check for a state the code itself rules out (celarye on #309, about an unknown section id), and
  no `.trim()` unless the site was seen to need it (#309 "Do we need to trim").
- `try/catch` only around what throws. No catch that only rethrows `String(e)` (#152) **[check]**;
  an empty catch needs a comment saying why the data is optional **[check]**. Let errors reach
  Paperback (celarye on #210).
- No global patches of SDK prototypes to hide app behaviour (niclim on #192, `Form.prototype`).
- Do not reproduce a site's confusing control just because the site has it (niclim on #264: "site
  does it, doesn't mean we have to replicate it"); celarye found the same code "tricky to follow".
- Comments say why, in a line; no boilerplate (#238 "remove comments like this"), dividers
  **[check]**, JSDoc narration or commented-out code. No `console.*` **[check]**.
- Do not move code that is not part of the change (#287 "makes diffing the change harder"), and let
  oxfmt order the imports (#298).
- Names match what they hold (#185, #142), and a form class ends in `Form` (#298) **[check]**; format with the repository's oxfmt, not an IDE
  formatter (#208, #246, #271).

## 4. Requests and Cloudflare

- `makeRequest(request): Promise<string>` in `network.ts` is the only function that sends requests,
  with no variants for HTML, JSON or an endpoint. It sends and decodes, nothing else, except that an API
  with the same steps for every call, such as GraphQL, may have it build the request and unwrap the data.
  **[guide] [check]** (We used to write one helper per payload kind and compare with 200.)
- The interceptor's `interceptResponse` throws `CloudflareError` when the `cf-mitigated` header is `challenge`,
  then an error with the status outside 200 to 299, with the API's own explanation when it sends one.
  There it covers the images the app loads itself. What a successful response contains is the parser's
  concern. **[guide] [check]** From 2026-12-25 to 12-31 the guide had both checks in `makeRequest`.
- The rate limiter and each interceptor have different IDs, such as `"rateLimiter"` and `"interceptor"`:
  registering one removes the other. **[guide] [platform] [check]** NovelArchive, AllManga, MyReadingManga,
  TempleScan and ValirScans here, and MangaFox, MangaKatana and PunkRecords upstream, had `"main"` twice and so
  no rate limiter. A limiter that starts working needs its number checked, and covers without a file
  extension let through (NovelArchive).
- `initialise` registers the rate limiter, then the cookie storage, then the main interceptor. One
  `CookieStorageInterceptor` per source: they share an ID and their storage. **[guide] [check]**
- Send object bodies as `JSON.stringify(body)`: the bridge turns `0` into `false`. **[platform]
  [check, note]**
- Rate limit every source **[check]**. Use the site's published limit; without one start at strict 1/s, balanced
  3/s or loose 10/s and adjust it to the site **[guide]**; `bufferInterval` is
  seconds; extensionless image URLs are not skipped by `ignoreImages` **[platform]**. No
  hand-rolled pacing (`173bccd`); `setTimeout` does not exist on the device **[check]**.
- `interceptRequest` sets `referer` and `user-agent`; it runs on the first request only, so
  re-apply headers in `setRedirectHandler` when redirects need them (Mangago). **[platform]**
- Detect Cloudflare once, in the interceptor, from the `cf-mitigated` header alone: celarye on #309
  called the 403 and 503 statuses "not reliable". **[guide] [check]**
- A `CloudflareError` asks for a `GET` of the failed request's own URL, since another page may show no
  challenge, with the user agent every request uses. Another page only when that URL can't show it, such as
  some API URLs, with a comment saying so. **[guide] [check]**
- `cloudflareBypassCompleted(request, cookies, localStorage)` stores the cookies in
  a `CookieStorageInterceptor({ storage: "stateManager" })` exported from `network.ts`: only the Cloudflare
  ones (`/^_{0,2}cf/`), unless the website needs others, which a comment names. **[guide] [check]** Cookies
  without `expires` do not survive a restart.
  **[platform]**
- `processTitlesForUpdates` only when the site can tell which titles were updated without a request
  for each one. **[guide]** Our Cloudflare probe in it goes when a source is submitted.
- WebView requests bypass interceptors: rate limit and pass cookies yourself (MangaFire).

## 5. Discover, search and pagination

- `getDiscoverSectionItems` is a thin switch or map on `section.id`; one parameterised handler
  covers sections that differ by a token (MangaFire). Section ids live in one `as const` `SECTIONS`
  object (niclim's HiveToons rewrite replaced `SECTION_*` constants).
- Section and search items carry `contentRating` when the listing says enough to set it (template
  `3354985`). No two sections share a title (celarye on #309).
- **One request per section; never a detail request per card.** niclim removed HiveToons'
  `.slice(0, 8)` plus `Promise.all` detail fetch and mapped the listing payload. **[check, note]**
- Paging follows the API's own signal; no `.slice()` caps or invented sizes; advanced search
  pages too (#214). `hasMore` from the unfiltered page.
- **Never put `undefined` in `Metadata`** (paging state, form results, chip `searchQuery`): omit
  the key; the bridge crashes on it. **[platform] [check, note]**
- An empty search must return results: the default test searches `{ title: "" }`. **[platform]**
- Wire every filter in the site's casing, exclusions included; say in the form when title search
  and filters cannot combine (#214). A details tag id comes from the same function as the filter
  option (`173bccd`).
- Sorts: the app has no direction toggle, so list each field and direction as one option.
- The first sort is the default, and it stays selected while its id is still in the list. A search
  default such as Relevance therefore leads the list with or without text (BatCave, MangaFire,
  RoyalRoad, WeebCentral); adding it only once there is text does nothing on the phone, unless the
  old default's id leaves the list too (MangaDot). **[check, note]**
- A setting that applies to every list is applied once at the dispatcher.

## 6. Chapters and readers

- The site's real chapter id; never a count or position.
- Keep chapter numbers, volumes, groups and dates from the site; no `Date.now()` at parse time
  **[check, note]**. `volume: 0` when the site has none (unset shows "Vol. TBA"); strip a leading
  number from `title` (the row reads "Chapter N - title"); `version` labels duplicate uploads;
  keep `chapNum` monotonic, `sortingIndex` did not reorder the list in a device test. **[platform]**
- One access predicate (`isLocked || price > 0 || …`) for lists, labels and reader guards
  (HiveToons `c9fa802`). Keep locked chapters listed; opening one throws a message saying why. The
  default test opens `chapters[0]`, so a locked newest chapter fails it.
- Build page lists from a total and a URL template, not a next-page walk (`173bccd`).
- Novels: `{ type: "html" }` in a namespaced XHTML document, XML-safe entities, void elements
  closed; `contentType: "novel"`. Validate with `xmllint --noout`. **[platform]**
- `isWebtoon` (types alpha.93) comes from the site's own type or format field in the details
  payload: true for Manhwa, Manhua, Webtoon or Long Strip, false otherwise. Never derive it from a
  title, genre tag or language, and do not fetch anything extra for it. A site with only "Comic"
  or only an origin country leaves it unset. **[platform]**
- `additionalInfo` is a reader-facing table on the title page (types alpha.95): Title Case labels
  (`Views`, `Year`), display values, nothing internal. Ids and routing data go in the id
  (niclim). **[platform] [check, note]**
- Pass images through untouched; GIFs animate.

## 7. Ids

- Self-sufficient (niclim) and small (Seyden): the shortest stable key the site has, never a full
  URL, since the manga id is stored on every chapter. Keep a mirror host in the id only when the
  site serves a title from varying hosts.
- Sanitise every id-typed field (manga, chapter, `Tag.id`, section ids, form row ids) with the
  canonical `const SAFE_ID_REGEX = /[^a-zA-Z0-9._\-@()[\]%?#+=/&:]/g;` (#214 "app does not
  accept id values outside of those in the regex"). **[check]**
- Form items and row values built from a site's names (genres, publishers, groups) are ids too:
  encode or sanitise them and decode on change. Toonkotsu shipped `Award Winning` and
  `〇〇 Scans` as ids and both crashed the settings and the search form on the device. A source
  whose forms list site names gets a unit test that walks every form with
  `test/unit/helpers/ids.ts` (`unsafeIds(form.getSections())` must be empty); the walk also
  builds each list, so it catches a `maxItemCount` of 0 from an empty list. **[note]**
- Encode and decode once; no legacy-migration loops in new sources (niclim).

## 8. State and caching

- `Application.setState(value, key)`, value first **[check, note]**; clear with `undefined`, not
  `""` (celarye on #196) **[check, note]**; `0` reads back as `false`.
- No second cache over app state (#196 "no point having 2 layers of caching"), and no in-memory
  cache at all: on #309 celarye had the home page cache removed, since caching belongs in the
  toolchain. Request a changing taxonomy each time; one that never changes is a constant
  (`173bccd`). This replaces the `genresPromise ??= fetchGenres()` memo niclim's guide used.
  **[check]**
- Every saved value has its own get and set function, which hold its key, type and default: settings in
  `forms.ts`, others beside the code that loads them, such as `network.ts` for a login token. No generic
  `getSetting(key)` around the state. **[guide] [check]**
- Login tokens and passwords go in `getSecureState`/`setSecureState` (MangaDex). **[guide] [check]**
- `Application.invalidateDiscoverSections()` after settings that change Discover.
- `forms.ts` has a get and a set function per setting, and nothing else reads or writes its key.
  A source with both a search and a settings form splits it into `forms/search.ts` and `forms/settings.ts`,
  settings accessors in the second (owner, 2026-12-30; five merged sources do, AllManga and MangaFire among them).
  The guide keeps a directory for a file too large to navigate, so fold it back if a reviewer asks.
  **[guide]** Settings accessors live in the forms layer; no `FormState` class (#156) **[check]**; do not pass
  the extension into a form (#156).

## 9. Forms and text

- `SelectRow` takes `items` and `layout`; `options` is deprecated (MangaFire still uses it, so a
  note). **[check, note]** `maxItemCount` matches the selection.
- Callbacks: `closureSelector(this, "id", async (value) => { … })` **[guide]**; older sources use
  `Application.Selector(this as ConcreteForm, "method")`. The object must stay referenced. Rows filled from the network: fetch in `formDidAppear`, then `reloadForm()`.
- Functional text is text: `Locked`, `English`; `★ 8.9` is fine. Merged sources still carry a lock
  emoji (HiveToons) and flag emoji (MangaFire), so emoji are a note, but `langCode` is an IETF code
  (#246). **[check, note]**
- `MangaInfo.rating` is 0..1. Run scraped text through `Application.decodeHTMLEntities`
  (`3cc4d2b`).

## 10. Tests, versions and commits

- `src/tests/<Name>.ts` is the generated baseline (#238 "no need to define custom manga
  for test suite"). Two options are allowed: skipping the group of a method that needs a WebView
  (`chapterProviding: false`), and a search string when an empty search gives nothing usable
  (`searchResultsProviding: { getSearchResults: [{ title: "one" }, undefined, undefined] }`). Never a
  hardcoded title or chapter, which can disappear. **[guide] [check]** Our deeper tests live in `test/unit/`, which never ships.
- Bump `version` once per pull request, not per commit. **[guide]** A new source starts at `1.0.0`,
  as celarye asked on #309, though the guide's example and every merged source are
  `1.0.0-alpha.N`. Here every push bumps it. **[check]**
- Commit type is the highest semver impact (celarye on #192); `type(Scope): summary`.
- A person writes the pull request's title and text, issues and replies; AI may translate or correct a
  text they wrote. Commit messages may be drafted by a tool since 2026-12-30, short, technical, accurate
  and Conventional, and the person reads each one before opening the PR. **[AI policy]** The `Assisted-by: Tool:model` trailer
  (#192) is optional since December 2026, and an agent is never a co-author **[check]**.
- A new source, removal, rename or domain change updates the README list (#185). **[check]**
- Answer a review with new commits, so the reviewer sees what changed; do not rewrite reviewed ones.
  **[guide]** Never merge `0.9/stable` into the branch (#156, #298): rebase when it conflicts.
- Work from a feature branch; a PR from the fork's default branch "is an anti-pattern" (#298).

## Local listing presentation

Owner preference, 2026-11-04: keep ordinary Discover/update/search subtitles to two facts at
most. Latest chapter comes first (`Ch. 23`); a known total is `23 Chs`, never `Ch. 23`.
For mixed comic/novel catalogs, prefer chapter plus type; otherwise chapter plus `★ rating`,
then chapter alone. Views/follows can occupy the second slot when more useful information is
absent. Hero carousels can use additional native fields; a metric icon needs only a compact
number, with no repeated `views`/`reads` label. Rankings stay in hero supertitles.
Use listing data only, with no per-title enrichment requests. Test exact outputs and missing
fields. Coverless site cards still need a valid absolute image URL before crossing the bridge;
use a verified site image or omit only the affected card. Empty literal URLs fail the checker.

Owner clarification, 2026-11-04: Swarm totals use `N Chapters | Type`; latest chapter numbers
remain `Ch. N | Type`. Capitalize Manga/Manhwa/Manhua consistently. Use specific type fields
before generic labels; omit Comic/Other when a specific classification is absent. Do not infer
a type from the title or translated language, and do not fetch each title just for a label.
