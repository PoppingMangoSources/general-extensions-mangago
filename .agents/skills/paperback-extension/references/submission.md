# Submitting to inkdex

`inkdex/general-extensions` (`0.9/stable`) is to this repository what Aidoku-Community is to
our Aidoku fork: sources mature here on `0.9/test`, then go upstream one per pull request.

## Branches here

- `0.9/test` is where our sources live and what our repository page publishes.
- `0.9/stable` mirrors `inkdex/general-extensions` `0.9/stable` with our README and homepage
  theme. Bring upstream in with `scripts/sync-upstream.sh` (a merge; history is never
  rewritten). Do not develop sources there.
- A submission goes out on its own branch built from upstream, never from `0.9/test`.

## Building the branch

inkdex wants every PR title, description, issue and reply written by a person, and closes pull requests
or bans contributors over it; reviewing generated text is not enough. An agent lists what changed, in
plain facts, and may fix the spelling of what they wrote. Commit messages are the one exception since
2026-12-30: an agent may draft them, short, technical, accurate and Conventional, and the person reads
and edits every one before opening the PR, the commits already on the branch included. Say in the reply that a
message is a draft for them to read. GitHub fills a PR's title and description from a single commit: that
text has to be the person's own. The `AGENTS.md` in inkdex's repositories still forbids drafting commit
messages; the policy it points to is the newer text.

```sh
PATH=/opt/node24/bin:$PATH scripts/pr-branch.sh <Name> -m "<subject>" -b "<body>"
PATH=/opt/node24/bin:$PATH scripts/pr-branch.sh <Name> -m "<subject>" --topic <words> --push
PATH=/opt/node24/bin:$PATH scripts/pr-branch.sh <Name> -m "<subject>" --add --push   # after a review
```

`--assisted-by "Tool:model Tool:model"` adds the optional `Assisted-by:` trailer.

It creates a worktree on `upstream/0.9/stable`, copies only `src/<Name>/` and
`src/tests/<Name>.ts` from `--from` (default `HEAD`), sets the version (a new source
`1.0.0`, an upstream one the next after upstream's; `--version` overrides it), adds the README entry in alphabetical
order, then runs upstream's own `npm ci` and `conformance`, our source rules with `--submission`, the live tests
through `check-tests.mjs`, and `check-submission.mjs`. `--site-blocked` goes on when Cloudflare alone stopped the live tests; the PR then has
to say so. The branch is `feature/<name>` for a new
source and `fix/<name>-<topic>` for an upstream one (inkdex's own is `fix/mangafire-ratelimit-2`), made only when the person is ready to submit. It
commits as Popmango Extensions, unsigned: never
a `Co-Authored-By`, session link or "Generated with" line in the commit or the PR text. It pushes
only with `--push` and never opens a PR.

`check-submission.mjs` fails if any commit (not only the final diff) touches a file outside the
source, its test and its README line, if a commit is a merge, names a tool as co-author or is not a Conventional Commit, or
if the version is wrong.

## Before opening the PR

- Reread inkdex's CONTRIBUTING.md, its AGENTS.md and its AI policy (`inkdex/.github`): all changed in December 2026.
- Read `review.md` against `git diff upstream/0.9/stable feature/<name>`.
- If the source is on a generic theme, it goes to that theme's repository instead: `src/generic` with a
  `config.ts` (`basePbConfig`, `BASE_VERSION`, `customVersion`), and per website a `pbconfig.ts` that sets
  `name`, `description` and only what differs. Never hardcode its version, and add maintainers to the
  base list instead of replacing it.
- Workflows and configuration files change in `inkdex/template-extensions` first, never in the
  repository a source goes to.
- Check the README URL the script inserted.
- Fill in the template (`inkdex/general-extensions/.github/pull_request_template.md`): summary
  in one to three sentences, every box honestly, the AI-assistance box. Say what was exercised
  on a device and what was not. Explain a deliberate departure from a merged pattern (a
  hardcoded genre list because the API has none, as on AllManga #238).
- The person reads the commit message, writes the PR and opens it.
- **Inkdex Compliance** (`inkdex-compliance.yaml`) runs inkdex's own checks on a pushed submission
  branch before the PR exists: types, lint, format, licences, bundle, our scope and strict source
  rules, and the live tests as a report. `pr-branch.sh --push` starts it when `gh` can.

## Review rounds

- Each comment gets a change or a reasoned reply. Fix on `0.9/test` first (with a bump there),
  then `pr-branch.sh --add`, which puts it on the submission branch as a new commit and pushes without
  force. Answer every open comment, the older ones too (celarye, #309).
- Fetch the branch first: maintainers push to contributors' branches (niclimcy pushed
  `c064615` onto `feature/allmanga` and rewrote HiveToons in place). Their commit is the fix to
  copy back to `0.9/test`; read it as a review (`evidence.md` lists what each rewrite removed).
- Keep the branch linear: rebase on `upstream/0.9/stable`, never merge it in (#156). A maintainer
  may offer to squash.
- Add each new review comment to `evidence.md`, and its rule to `standards.md` (and to
  `check-sources.mjs` if it can be detected offline) in the same commit as the fix.

## After the merge

The upstream copy wins. Bring it back with `scripts/sync-upstream.sh`, then compare `0.9/test`'s
copy with `git diff upstream/0.9/stable HEAD -- src/<Name>` and take the maintainer's changes
into `0.9/test` before the next fix, so the two do not drift.
