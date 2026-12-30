#!/usr/bin/env node
// `paperback-cli test` silently skips a source with no test file, and before toolchain
// 1.0.0-alpha.95 it also exited 0 when tests failed. This reads the --output report and fails on
// either, so callers that run it with `|| true` still see the real result.
//
// Exits 3 when every failure is a Cloudflare challenge: the source is unverified, not broken.
//
//   node scripts/check-tests.mjs [--report bundles/tests.json] [Name...]

import fs from "node:fs";

export function summarize(report, expected = []) {
  const problems = [];
  for (const name of expected) {
    if (!(name in report))
      problems.push(
        `${name}: no result in the report (missing src/tests/${name}.ts, or the bundle failed)`,
      );
  }
  let passed = 0;
  let challenged = 0;
  for (const [name, result] of Object.entries(report)) {
    if (result.error) problems.push(`${name}: ${result.error}`);
    for (const t of result.tests ?? []) {
      if (t.status === "pass" && !t.error) passed++;
      else {
        problems.push(`${name} > ${t.name}: ${t.status}${t.error ? ` (${t.error})` : ""}`);
        if (t.cloudflare) challenged++;
      }
    }
    if (!result.error && !(result.tests ?? []).length) problems.push(`${name}: ran no tests`);
  }
  return { passed, problems, blocked: challenged > 0 && challenged === problems.length };
}

function main(argv) {
  let reportPath = "bundles/tests.json";
  const expected = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--report") reportPath = argv[++i];
    else expected.push(argv[i]);
  }
  if (!fs.existsSync(reportPath)) {
    console.log(`No test report at ${reportPath}: run \`npm test\` (it writes the report) first.`);
    return 1;
  }
  const { passed, problems, blocked } = summarize(
    JSON.parse(fs.readFileSync(reportPath, "utf8")),
    expected,
  );
  for (const problem of problems) console.log(`${blocked ? "BLOCKED" : "FAIL"} ${problem}`);
  console.log(`${passed} test(s) passed, ${problems.length} problem(s).`);
  if (problems.length) {
    console.log(
      "A failure can be the live site or the sandbox's network rather than the source: read the error before blaming either.",
    );
  }
  if (blocked) return 3;
  return problems.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
