#!/usr/bin/env bash
# Builds an inkdex/general-extensions submission branch for one source, in its own worktree,
# from upstream/0.9/stable. Only src/<Name>/, src/tests/<Name>.ts and the README entry are
# taken from this repo; everything else (package.json, lockfile, formatter) is upstream's, so
# conformance runs with the versions the maintainers run.
#
#   scripts/pr-branch.sh <Name> -m "<commit subject>" [-b "<commit body>"] [--topic <words>]
#     [--from <ref>] [--version <x.y.z>] [--assisted-by "<Tool:model>"] [--add] [--push]
#     [--site-blocked]
#
# New source: branch feature/<name>, version 1.0.0. Upstream source: branch fix/<name>[-<topic>],
# the version after upstream's. --add puts a review fix on the pushed branch as a new commit.
# --site-blocked goes on when Cloudflare alone stopped the live tests, which the PR has to mention.
# inkdex wants pull requests written by a person, who also reads a drafted commit message before
# opening one, so the script never opens a pull request.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NAME=""
SUBJECT=""
BODY_TEXT=""
TOPIC=""
TRAILER=""
WANTED_VERSION=""
ADD=0
SITE_BLOCKED=0
FROM=HEAD
PUSH=0
while [ $# -gt 0 ]; do
  case "$1" in
    -m) SUBJECT=$2; shift 2 ;;
    -b) BODY_TEXT=$2; shift 2 ;;
    --topic) TOPIC=$2; shift 2 ;;
    --assisted-by) TRAILER="Assisted-by: $2"; shift 2 ;;
    --version) WANTED_VERSION=$2; shift 2 ;;
    --add) ADD=1; shift ;;
    --site-blocked) SITE_BLOCKED=1; shift ;;
    --from) FROM=$2; shift 2 ;;
    --push) PUSH=1; shift ;;
    -*) echo "unknown option $1" >&2; exit 2 ;;
    *) NAME=$1; shift ;;
  esac
done
[ -n "$NAME" ] && [ -n "$SUBJECT" ] || { sed -n '2,16p' "$0" >&2; exit 2; }
case "$(node -p 'process.versions.node.split(".")[0]')" in
  2[4-9]|[3-9][0-9]) ;;
  *) echo "Node 24+ is required (CI uses 24; tests need its globals). Try PATH=/opt/node24/bin:\$PATH." >&2; exit 2 ;;
esac

cd "$ROOT"
git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/inkdex/general-extensions
git fetch --quiet upstream 0.9/stable
git cat-file -e "$FROM:src/$NAME/pbconfig.ts" 2>/dev/null || { echo "$FROM has no src/$NAME" >&2; exit 1; }

LOWER=$(echo "$NAME" | tr '[:upper:]' '[:lower:]')
if git cat-file -e "upstream/0.9/stable:src/$NAME/pbconfig.ts" 2>/dev/null; then
  BRANCH="fix/$LOWER${TOPIC:+-$TOPIC}"
  UPSTREAM_VERSION=$(git show "upstream/0.9/stable:src/$NAME/pbconfig.ts" | sed -nE 's/.*version: *"([^"]+)".*/\1/p')
  VERSION=$(node -p 'process.argv[1].replace(/\d+$/, (n) => Number(n) + 1)' "$UPSTREAM_VERSION")
else
  BRANCH="feature/$LOWER"
  VERSION="1.0.0"
fi
[ -z "$WANTED_VERSION" ] || VERSION=$WANTED_VERSION

WORKTREE="${TMPDIR:-/tmp}/pb-submission-$NAME"
if [ -e "$WORKTREE" ]; then git worktree remove --force "$WORKTREE" 2>/dev/null || rm -rf "$WORKTREE"; fi
git worktree prune
START=upstream/0.9/stable
SCOPE=()
if [ "$ADD" = 1 ]; then
  git fetch --quiet origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  START=origin/$BRANCH
  SCOPE=(--in-review)
  # One bump per pull request: a review fix keeps the branch's version.
  VERSION=$(git show "$START:src/$NAME/pbconfig.ts" | sed -nE 's/.*version: *"([^"]+)".*/\1/p')
fi
git worktree add --quiet --no-track -B "$BRANCH" "$WORKTREE" "$START"

cd "$WORKTREE"
rm -rf "src/$NAME"
git -C "$ROOT" archive "$FROM" "src/$NAME" "src/tests/$NAME.ts" | tar -x -C "$WORKTREE"
sed -i -E "s/(version: *\")[^\"]+(\")/\1$VERSION\2/" "src/$NAME/pbconfig.ts"

grep -q SPDX-License-Identifier "src/tests/$NAME.ts" ||
  sed -i '1i // SPDX-FileCopyrightText: 2026 The Inkdex maintainers\n//\n// SPDX-License-Identifier: AGPL-3.0-or-later\n' "src/tests/$NAME.ts"

if ! grep -q "\[$NAME\]" README.md; then
  URL=$(grep -rhoE '"https://[^"/]+[^"]*"' "src/$NAME/models.ts" "src/$NAME/main.ts" 2>/dev/null | head -1 | tr -d '"' | sed -E 's#^(https://[^/]+).*#\1#')
  node - "$NAME" "${URL:-https://example.invalid}" <<'NODE'
const fs = require("node:fs");
const [name, url] = process.argv.slice(2);
const lines = fs.readFileSync("README.md", "utf8").split("\n");
const entries = lines.map((line, i) => [line, i]).filter(([line]) => /^- \[[^\]]+\]\(/.test(line));
const after = entries.filter(([line]) => line.slice(3).toLowerCase() < name.toLowerCase()).pop() ?? [null, entries[0][1] - 1];
lines.splice(after[1] + 1, 0, `- [${name}](${url})`);
fs.writeFileSync("README.md", lines.join("\n"));
NODE
  echo "Added README entry - [$NAME](${URL:-?}). Check the URL is the site's home page."
fi

# inkdex's install runs husky, which would switch off the hooks of every worktree of this clone.
export HUSKY=0
# inkdex's template has the badges package, but general-extensions does not yet.
if grep -q '@inkdex/extension-badges' "src/$NAME/pbconfig.ts" && ! grep -q '@inkdex/extension-badges' package.json; then
  npm install --silent --save-dev @inkdex/extension-badges@^1.0.0
  git add package.json package-lock.json
  echo "Added @inkdex/extension-badges to the package files: the guide says to ask before adding a dependency."
else
  npm ci --silent
fi
npx oxfmt "src/$NAME" "src/tests/$NAME.ts" README.md >/dev/null
npm run --silent conformance
node "$ROOT/scripts/check-sources.mjs" --submission --root "$WORKTREE" "$NAME"
npm test --silent -- "$NAME" >/dev/null || true
node "$ROOT/scripts/check-tests.mjs" --report bundles/tests.json "$NAME" || {
  # inkdex accepts a test stopped by the site when the pull request says so.
  [ $? = 3 ] && [ "$SITE_BLOCKED" = 1 ]
} || {
  echo "Tests failed. If the failure is the live site or this sandbox's network, say so in the PR (--site-blocked goes on past Cloudflare); otherwise fix the source first." >&2
  exit 1
}

git add -A "src/$NAME" "src/tests/$NAME.ts" README.md
BODY=()
[ -z "$BODY_TEXT" ] || BODY+=(-m "$BODY_TEXT")
[ -z "$TRAILER" ] || BODY+=(-m "$TRAILER")
GIT_AUTHOR_NAME="Popmango Extensions" GIT_AUTHOR_EMAIL="297959108+PoppingMangoSources@users.noreply.github.com" \
  git -c user.name="Popmango Extensions" -c user.email="297959108+PoppingMangoSources@users.noreply.github.com" \
  -c commit.gpgsign=false commit --quiet -m "$SUBJECT" "${BODY[@]}"
node "$ROOT/scripts/check-submission.mjs" --cwd "$WORKTREE" --source "$NAME" "${SCOPE[@]}"

echo "Built $BRANCH at $WORKTREE ($(git log -1 --format='%h %s'))."
if [ "$PUSH" = 1 ]; then
  if [ "$ADD" = 1 ]; then git push origin "$BRANCH"; else git push --force-with-lease origin "$BRANCH"; fi
  # Without -R, gh picks inkdex's repository, because upstream is a remote too.
  REPO=$(git remote get-url origin | sed -E 's#^.*[:/]([^/]+/[^/]+)$#\1#; s#\.git$##')
  if gh workflow run inkdex-compliance.yaml -R "$REPO" --ref 0.9/test -f branch="$BRANCH"; then
    echo "Pushed, and Inkdex Compliance is running on it."
  else
    echo "Pushed. Run the Inkdex Compliance workflow with branch=$BRANCH before opening the PR."
  fi
else
  echo "Not pushed. Re-run with --push, or push $BRANCH yourself."
fi
