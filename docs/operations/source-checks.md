---
title: Source checks
type: operation
created: 2026-11-02
updated: 2026-12-31
sources:
  - code: scripts/check-sources.mjs
  - code: scripts/tests/check-sources.test.mjs
  - code: scripts/check-commits.mjs
  - code: scripts/validate.mjs
  - code: scripts/tests/enforcement.test.mjs
  - code: .claude/settings.json
  - code: .github/workflows/source-checks.yaml
  - code: .github/workflows/bundle-deploy.yaml
verified_at: 4396058d
---

# Source checks

`scripts/check-sources.mjs` checks the rules that need no network. FAIL rules come from inkdex
review comments, policy, SDK deprecations or device crashes; NOTE rules are ones merged code
disagrees on. Each rule has a failing and a passing test.

## Calibration (2026-11-02)

Run over inkdex `0.9/stable` (22 sources): no FAIL rule added this round fires on merged code. Old
FAILs fire only in older or specialised sources (MangaFox, MangaKatana, MangaDex, Mangapill's
header, non-square icons in Atsumaru and Roliascan). Notes kept as notes because maintainers merge
them: `SelectRow` `options` (11 sources), emoji (6), `setTimeout` (Mangago, MangaDex),
`function` declarations (Mangago, AllManga).

`metadata: undefined` ending paging appears in 20 merged sources, so only `undefined` values
inside a `Metadata` object fail.

## Our backlog (a note, not a failure, while it is unchanged)

Since 2026-11-22 a custom test file that the comparison base already had is a NOTE, so it never blocks an
unrelated push to that source; changing it still fails. A spaced `name` is a note again since 2026-12-31, and
fails a submission: inkdex's guide asks for PascalCase without spaces. The owner keeps the display names (LuaComic stays
"Lua Comic"; the id is the folder, so a rename would not need a migration, but the label is the owner's choice).

- Generated test file replaced by custom cases: BunManga, Chikari, Cocomic, LikeManga, LuaComic,
  MangaHere, MangaHome (no test file at all), MVLEMPYR, Ranobes, RinkoComics, RokariComics,
  StoneScape, VyManga.
- README does not list: LuaComic, ScansGG, TempleScan.
- MyReadingManga, TempleScan and ValirScans: `interceptor-id`, so they have no working rate limiter. Each needs its
  limit and its image addresses checked when it is fixed, since the limit starts to apply.
- Cocomic: missing license header. KingOfShojo: empty catch. YaoiMe: `metadata-undefined`.

## inkdex's guide as rules, 2026-12-30

Rules from the December 2026 guide are notes on our sources and failures with `--submission`. They cover the
description, declared capabilities, the rate limiter, the `cf-mitigated` check, what `main.ts` and `models.ts`
hold, classes, and settings read outside `forms.ts`. Four stay notes even there, because the guide allows
exceptions or #309 passed review with them: a parser's second input, a helper used once, a constant beside
its function, and `SelectRow` `options`. Not checked, because they need the site or a reader: the content
rating, the request rate, whether the last page comes from the response, and whether an id is the site's own.

> ⚠️ `check-rule-tests.mjs` switches rules off by finding their calls in the text. It matched `add(` only, so
> the guide's rules, written `note(`, were reported as tested without being tried. A new way to report a
> finding has to be added to its pattern.

> ⚠️ `gh` picks inkdex's repository here, since `upstream` is a remote. Always pass `-R`.

## The revision of 2026-12-31

Eleven rules were added: `interceptor-id`, `interceptor-registered`, `cookie-order`, `request-checks`,
`cloudflare-url`, `cloudflare-cookies`, `generic-state`, `secure-state`, `main-implements`, `pbconfig-developers` and
`test-hardcoded`; `pbconfig-name` and `test-file` changed sides. `evidence.md` in the skill maps each to the guide's text.
`interceptor-id` alone fails outside a submission. Three merged sources break it, but the SDK's own code shows
that the first of two interceptors with one ID is gone.

> ⚠️ A limiter can be used without being registered: MangaHere's interceptor calls its reader limiter itself, so
> `interceptor-registered` accepts a call to `interceptRequest`.

> ⚠️ Unit tests that stub `scheduleRequest` skip the interceptors, so they can't see a check that lives there.
> `test/unit/helpers/requests.ts` sends a request through the registered ones, by ID like the app.

## Repository and commit gates

`npm run validate -- --base origin/0.9/test` runs the commit check, conformance, agent-doc
sync, script tests, changed-source checks and tests, then the bundle and layout checks. The
pre-push hook and both checking and publishing workflows use this entry point. Tooling-only
changes still run the repository checks. Live-site and device checks remain separate.

`npm run hooks` installs the local hooks and configures the owner's identity with signing
disabled. Claude's SessionStart hook does the same; its shared settings disable commit and PR
attribution and session URLs. The commit-message hook checks pending messages, and the push
and CI checks examine raw metadata across the actual update range, including merge parents
and commits already on the remote. The upstream submission branch exception for `Assisted-by`
is retained; the test branch allows no attribution trailers. See the root guide for the
canonical policy and allowed owner identity.

An unexpected Stop-hook execution error blocks completion. Regression tests exercise a real
installed commit hook, an invalid merged commit and broken hook input, alongside the settings
and workflow wiring.

The pinned actionlint release has stale input metadata for `actions/create-github-app-token@v3`.
Its official action definition accepts `client-id`; `.github/actionlint.yaml` suppresses only
the two resulting input diagnostics in `registry-management.yaml`. Other diagnostics still
fail workflow validation.

## Presentation and cover URLs, 2026-11-04

`empty-image-url` rejects literal empty `imageUrl`/`thumbnailUrl` properties. Computed values
still need runtime coverage: YaoiMe's live coverless card reproduced a whole-row native crash.
`test/unit/Listings.test.ts` checks the shared two-fact subtitle contract, chapter zero,
latest-versus-total labels and compact metrics. Per-source regression tests verify the mappers
actually use that contract. The new formatters make no additional network requests.

Calibration found no empty-image literal findings across 22 merged reference sources.
Submission packaging includes the shared listing formatter when the submitted source imports
it, so the source remains buildable when copied out of the working branch.

## Branch parity and historical attribution, 2026-11-04

Shared guidance and enforcement belong on both branches. Attribution settings alone do not
rewrite older messages: the stable sync commit retained a co-author/session footer despite
later owner-only commits. Historical cleanup recreates that merge and its descendants with
unchanged trees and the same upstream parent, then advances the branch with an expected-head
lease. Imported upstream commits retain their original authors.

Stable now carries the working branch's session setup, commit-msg/pre-push hooks, owner-only
commit checks, shared validation and publication workflows. Future upstream syncs preserve
`.github` as well as guides, skills, hooks and scripts, and restore our npm commands even when
upstream defines commands with the same names. Regression coverage exercises that merge path.

## Workflows and the default branch, 2026-12-30

GitHub runs scheduled and `workflow_run` jobs from the default branch only, and that is `0.9/test`
since 2026-12-30. Its Run Tests job covers every source here, so it now:

- runs once a day instead of every hour, and only reports on schedule (`--ignoreErrors`, as inkdex's does);
- solves Cloudflare challenges with FlareSolverr, like the other three workflows that call a site.

`scripts/pr-branch.sh --push` starts Inkdex Compliance from `0.9/test`. Registry Management runs only in
inkdex's organization: it needs their app's key, and here it had failed after every deploy.

Aidoku's newer rules (its `check-sources.py` up to 2026-12-30) were read for this repository too. They
are about Rust, its host or its reviewer, and no inkdex review asks for their like, so none were copied. Its
`capabilities.md` check was: `scripts/tests/platform.test.mjs` holds `platform.md` to the SDK.
