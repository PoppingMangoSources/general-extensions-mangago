#!/usr/bin/env node
// Checks that a branch meant for an inkdex/general-extensions pull request carries one source
// and nothing else: every commit, not just the final diff, may touch only src/<Name>/,
// src/tests/<Name>.ts and that source's README line, and the version must follow upstream's. The one
// package change allowed is adding inkdex's own badges, which their template has.
//
//   node scripts/check-submission.mjs --source <Name> [--head HEAD] [--base upstream/0.9/stable] [--cwd <dir>] [--in-review]
//
// --in-review: a branch under review gets new commits instead of a rebase, so it may be behind.

import { execFileSync } from "node:child_process";

const run = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryRun = (cwd, ...args) => {
  try {
    return run(cwd, ...args);
  } catch {
    return undefined;
  }
};
const version = (text) => text?.match(/\bversion:\s*["'`]([^"'`]+)["'`]/)?.[1];

export function allowedPath(name, file) {
  return file === "README.md" || file === `src/tests/${name}.ts` || file.startsWith(`src/${name}/`);
}

const BADGES = "@inkdex/extension-badges";

/** Whether a package file differs between two commits only by the added badges package. */
function onlyAddsBadges(cwd, file, from, to) {
  if (file !== "package.json" && file !== "package-lock.json") return false;
  const [before, after] = [from, to].map((ref) =>
    JSON.parse(tryRun(cwd, "show", `${ref}:${file}`) ?? "{}"),
  );
  const root = file === "package.json" ? after : after.packages?.[""];
  if (!root?.devDependencies?.[BADGES]) return false;
  delete root.devDependencies[BADGES];
  delete after.packages?.[`node_modules/${BADGES}`];
  return JSON.stringify(before) === JSON.stringify(after);
}

// The versions a submission may carry, the usual one first.
export function expectedVersions(upstreamVersion) {
  if (!upstreamVersion) return ["1.0.0", "1.0.0-alpha.1"];
  const [, core, , alpha] = upstreamVersion.match(/^(\d+\.\d+\.\d+)(-alpha\.(\d+))?$/) ?? [];
  if (!core) return [];
  if (alpha) return [`${core}-alpha.${Number(alpha) + 1}`, core];
  const [major, minor, patch] = core.split(".").map(Number);
  return [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`];
}

export function checkSubmission({
  cwd,
  name,
  head = "HEAD",
  base = "upstream/0.9/stable",
  inReview = false,
}) {
  const problems = [];
  const mergeBase = tryRun(cwd, "merge-base", base, head);
  if (!mergeBase) return [`${head} shares no history with ${base}: build the branch from ${base}`];
  if (!inReview && mergeBase !== run(cwd, "rev-parse", base))
    problems.push(`${head} is not based on the current ${base}: rebase it`);

  const commits = run(cwd, "rev-list", "--reverse", `${mergeBase}..${head}`)
    .split("\n")
    .filter(Boolean);
  if (!commits.length) problems.push(`${head} has no commits on top of ${base}`);
  for (const commit of commits) {
    const short = commit.slice(0, 7);
    const parents = run(cwd, "rev-list", "--parents", "-n", "1", commit).split(" ").length - 1;
    if (parents > 1) problems.push(`${short} is a merge commit: submissions are linear`);
    const subject = run(cwd, "log", "-1", "--format=%s", commit);
    if (
      !/^(feat|fix|chore|refactor|perf|docs|style|test|build|ci|revert)(\([\w.-]+\))?!?: .+/.test(
        subject,
      )
    ) {
      problems.push(`${short} "${subject}" is not a Conventional Commit (type(Scope): summary)`);
    }
    if (
      /^(co-authored-by:.*\b(claude|anthropic|codex|openai|chatgpt|copilot|cursor|gemini)\b|claude-session:)/im.test(
        run(cwd, "log", "-1", "--format=%b", commit),
      )
    ) {
      problems.push(`${short} names a tool as an author: inkdex's AI policy forbids it`);
    }
    for (const file of run(
      cwd,
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "-r",
      "--root",
      commit,
    )
      .split("\n")
      .filter(Boolean)) {
      if (!allowedPath(name, file) && !onlyAddsBadges(cwd, file, `${commit}^`, commit))
        problems.push(`${short} touches ${file}, outside ${name}`);
    }
  }

  const changed = run(cwd, "diff", "--name-only", mergeBase, head).split("\n").filter(Boolean);
  for (const file of changed)
    if (!allowedPath(name, file) && !onlyAddsBadges(cwd, file, mergeBase, head))
      problems.push(`the branch changes ${file}, outside ${name}`);

  if (changed.includes("README.md")) {
    const diff = run(cwd, "diff", "-U0", mergeBase, head, "--", "README.md")
      .split("\n")
      // README entries start with "-", so only the file headers are skipped, not "--" lines.
      .filter((line) => /^[-+]/.test(line) && !/^(---|\+\+\+) (a\/|b\/|\/dev\/null)/.test(line));
    for (const line of diff) {
      if (!line.startsWith("+") || !line.includes(`[${name}]`))
        problems.push(`README change is not just the ${name} entry: ${line}`);
    }
  }

  const upstreamVersion = version(tryRun(cwd, "show", `${mergeBase}:src/${name}/pbconfig.ts`));
  const headVersion = version(tryRun(cwd, "show", `${head}:src/${name}/pbconfig.ts`));
  const wanted = expectedVersions(upstreamVersion);
  if (!wanted.includes(headVersion)) {
    problems.push(
      `version is ${headVersion}; upstream has ${upstreamVersion ?? "no such source"}, so the submission should be ${wanted.join(" or ")}`,
    );
  }
  if (!upstreamVersion && !changed.includes("README.md"))
    problems.push(`a new source must add its README entry`);
  return problems;
}

function main(argv) {
  const options = { cwd: process.cwd() };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--source") options.name = argv[++i];
    else if (argv[i] === "--head") options.head = argv[++i];
    else if (argv[i] === "--base") options.base = argv[++i];
    else if (argv[i] === "--cwd") options.cwd = argv[++i];
    else if (argv[i] === "--in-review") options.inReview = true;
  }
  if (!options.name) {
    console.error(
      "usage: check-submission.mjs --source <Name> [--head <ref>] [--base <ref>] [--cwd <dir>]",
    );
    return 2;
  }
  const problems = checkSubmission(options);
  for (const problem of problems) console.log(`FAIL ${problem}`);
  console.log(
    problems.length
      ? `${problems.length} scope problem(s).`
      : `${options.name}: submission scope is clean.`,
  );
  return problems.length ? 1 : 0;
}

// The source a submission branch is about, read from the files it changes.
export function submittedSource({ cwd, head = "HEAD", base = "upstream/0.9/stable" }) {
  const files = run(cwd, "diff", "--name-only", `${base}...${head}`, "--", "src").split("\n");
  return files.map((file) => file.match(/^src\/([^/]+)\/pbconfig\.ts$/)?.[1]).find(Boolean);
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
