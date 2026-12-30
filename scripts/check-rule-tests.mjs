#!/usr/bin/env node
// Fails when a check-sources.mjs rule has no test that notices it switched off. Each add() and
// note() call is disabled in turn in a temporary copy of scripts/, and the rule tests run against that copy.
//
//   node scripts/check-rule-tests.mjs

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEST = "scripts/tests/check-sources.test.mjs";
const run = promisify(execFile);

async function passesWith(text) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "rule-tests-"));
  try {
    fs.cpSync(path.join(ROOT, "scripts"), path.join(work, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(work, "scripts/check-sources.mjs"), text);
    // A test run started from inside another one reports to it instead of failing.
    const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
    return await run(process.execPath, ["--test", TEST], { cwd: work, env }).then(
      () => true,
      () => false,
    );
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const original = fs.readFileSync(path.join(ROOT, "scripts/check-sources.mjs"), "utf8");
const calls = [...original.matchAll(/(?<=[\s)])(?:add|note)\((?=\s*(?:"|rule,))/g)];
const untested = [];
if (!(await passesWith(original))) throw new Error(`${TEST} fails before any rule is switched off`);

const queue = [...calls];
await Promise.all(
  Array.from({ length: os.availableParallelism() }, async () => {
    for (let call = queue.shift(); call; call = queue.shift()) {
      const end = call.index + call[0].length;
      const text = `${original.slice(0, call.index)}(() => {})(${original.slice(end)}`;
      if (!(await passesWith(text))) continue;
      const line = original.slice(0, call.index).split("\n").length;
      const rule = original.slice(end).match(/[\w-]+/)[0];
      untested.push(`scripts/check-sources.mjs:${line}: ${rule}`);
    }
  }),
);
for (const line of untested) console.log(`FAIL ${line} has no test that fails without it`);
console.log(`${calls.length} rule call(s) switched off, ${untested.length} untested.`);
process.exitCode = untested.length ? 1 : 0;
