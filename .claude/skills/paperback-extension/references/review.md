# Self-review

Read the diff against each line before calling a source done or opening a PR.
`scripts/review-source.sh <Name>` prints the bold lines as a checklist. A line you cannot answer
from the code or a live response is unverified: say so.

## Nothing lost

- **`npm run compare` shows no unexplained difference** in rows, cards, details, chapters, text, forms or sorts.
- **The old unit tests still pass or were ported**; each removed one has a named reason.

## Request cost

- **Each Discover section makes one request.** No `Promise.all` over cards for details.
- **No fan-out on a count you did not verify.**
- **Page lists come from a total and a template**, not a next-page walk.

## Matching merged code

- **Each feature follows the newest merged example** (`node scripts/upstream-usage.mjs <Name>`).
- **Names follow the merged vocabulary** (`makeRequest`, `parseMangaDetails`, `DOMAIN`).
- **If the source exists upstream, the diff is against upstream's copy** and maintainer changes
  are kept.
- **No class that only holds static methods, no Api class, no base class for helpers.**

## Device-only failures

- **No `undefined` value in any Metadata object** (paging, form results, chip queries).
- **Object request bodies are JSON.stringify-ed.**
- **No timers; WebCrypto use is limited to SHA, HMAC, AES-GCM/CBC, HKDF/PBKDF2.**
- **Every id field is sanitised** (manga, chapter, tags, section ids, form rows).
- **Rating is 0..1, volume is set, titles carry no leading chapter number.**

- **Ordinary subtitles contain at most two facts, latest chapter first when present.**
- **Mixed catalogs prefer chapter plus type; known totals use `N Chs` (Swarm: `N Chapters | Type`).**
- **Hero icons have compact numbers without repeated metric labels.**
- **Every returned cover is an absolute HTTP(S) URL, including coverless site cards.**

## Ids

- **Ids are the shortest stable site key**, never a full URL, and carry what later calls need.
- **Filter-option ids and details-page tag ids come from the same function.**
- **chapterId is the site's id**, never a count or position the site doesn't use itself.

## Filters, defaults and paging

- **Every exposed filter reaches the request**, in the site's casing, exclusions included.
- **A per-search pick replaces the stored default** rather than intersecting with it.
- **Defaults hide nothing the reader did not ask to hide.**
- **An empty search returns results; hasMore comes from the unfiltered page.**

## Failure paths

- **No blanket catch; every request-path catch rethrows CloudflareError.**
- **The interceptor alone checks the cf-mitigated header and the status; makeRequest only sends and decodes.**
- **Every interceptor and the rate limiter have their own ID, and the limit suits the site now that it applies.**
- **A CloudflareError asks for the failed request's own URL**, or a comment says why another page.
- **No error is caught to return an empty result; a missing id or title throws.**
- **Locked, empty and malformed readers throw a useful error; the newest chapter opens.**

## Simplicity

- **Nothing exported is unused; no single-use constant, wrapper or mapper outside its call site.**
- **No guard for a state that cannot happen, no cast or trim without a reason.**
- **No code moved or reordered that the change doesn't need.**
- **Comments explain why; none narrate.**

## Before inkdex

- **`check-sources.mjs --submission <Name>` passes**, and CONTRIBUTING.md was reread.
- **main.ts has no parsing or response checks; parsers take only the body.**
- **No in-memory cache, no processTitlesForUpdates probe, no src/utils import.**
- **The icon has no padding, section titles are unique, and names and titles are the website's own.**
- **Each saved value has its own get and set function; tokens and passwords are in secure state.**
- **A person wrote the PR title and text, and read the commit message.**

## Shipping

- **Version bumped, test file is the generated baseline, README lists the source.**
- **Live tests ran under Node 24 and check-tests.mjs passed**, or the report names the site or
  network failure.
- **The source's wiki page records any trap found.**
- **Anything only the app can show is listed as unverified.**

## Before claiming a finding

Verify it against the code: state the input that breaks it, and for a deletion confirm nothing
references it and `tsc` still passes. niclim's review on #192 is the model: he traced the value
through three files and compared with the old implementation before calling it a bug.
