import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { checkSubmission, expectedVersions, submittedSource } from "../check-submission.mjs";

function repo() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "submission-"));
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
      { cwd, stdio: "ignore" },
    );
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), text);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-qm", message);
  };
  git("init", "-q", "-b", "upstream");
  write("README.md", "- [Alpha](https://a.example)\n- [Zulu](https://z.example)\n");
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.4" };\n');
  write("package.json", "{}\n");
  commit("chore: base");
  git("checkout", "-q", "-b", "work");
  return { cwd, git, write, commit };
}

void test("expectedVersions starts new sources at 1.0.0 and bumps existing ones", () => {
  assert.deepEqual(expectedVersions(undefined), ["1.0.0", "1.0.0-alpha.1"]);
  assert.deepEqual(expectedVersions("1.0.0-alpha.4"), ["1.0.0-alpha.5", "1.0.0"]);
  assert.deepEqual(expectedVersions("1.2.3"), ["1.2.4", "1.3.0", "2.0.0"]);
});

void test("a branch behind upstream fails, unless it is under review", () => {
  const { cwd, git, write, commit } = repo();
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.5" };\n');
  commit("fix(Zulu): repair search");
  git("checkout", "-q", "upstream");
  write("package.json", '{"y":1}\n');
  commit("chore: upstream moves on");
  git("checkout", "-q", "work");
  const options = { cwd, name: "Zulu", base: "upstream" };
  assert.ok(checkSubmission(options).some((p) => p.includes("rebase")));
  assert.deepEqual(checkSubmission({ ...options, inReview: true }), []);
  assert.equal(submittedSource(options), "Zulu");
});

void test("a new source with its test and README line is clean", () => {
  const { cwd, write, commit } = repo();
  write("src/Demo/pbconfig.ts", 'export default { version: "1.0.0-alpha.1" };\n');
  write("src/tests/Demo.ts", "test\n");
  write(
    "README.md",
    "- [Alpha](https://a.example)\n- [Demo](https://d.example)\n- [Zulu](https://z.example)\n",
  );
  commit("feat: Add Demo");
  assert.deepEqual(checkSubmission({ cwd, name: "Demo", base: "upstream" }), []);
});

void test("a tool named as co-author fails, a person passes", () => {
  const { cwd, write, commit } = repo();
  const problems = () => checkSubmission({ cwd, name: "Zulu", base: "upstream" });
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.5" };\n');
  commit("fix(Zulu): Repair search\n\nCo-Authored-By: Jean <jean@example.com>");
  assert.deepEqual(problems(), []);
  write("src/Zulu/main.ts", "x\n");
  commit("fix(Zulu): Repair covers\n\nCo-Authored-By: Claude <a@example.com>");
  assert.ok(problems().some((problem) => problem.includes("names a tool")));
});

void test("a commit outside the source fails even when a later commit reverts it", () => {
  const { cwd, write, commit } = repo();
  write("src/Demo/pbconfig.ts", 'export default { version: "1.0.0-alpha.1" };\n');
  write(
    "README.md",
    "- [Alpha](https://a.example)\n- [Demo](https://d.example)\n- [Zulu](https://z.example)\n",
  );
  write("package.json", '{"x":1}\n');
  commit("feat: Add Demo");
  write("package.json", "{}\n");
  commit("chore: revert package");
  const problems = checkSubmission({ cwd, name: "Demo", base: "upstream" });
  assert.ok(problems.some((p) => p.includes("package.json")));
});

void test("an update must bump upstream's version by one", () => {
  const { cwd, write, commit } = repo();
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.9" };\n');
  commit("fix(Zulu): repair search");
  assert.ok(
    checkSubmission({ cwd, name: "Zulu", base: "upstream" }).some((p) => p.includes("alpha.5")),
  );
});

void test("a non-conventional subject and an edit to another README line fail", () => {
  const { cwd, write, commit } = repo();
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.5" };\n');
  write("README.md", "- [Alpha](https://alpha.example)\n- [Zulu](https://z.example)\n");
  commit("Update stuff");
  const problems = checkSubmission({ cwd, name: "Zulu", base: "upstream" });
  assert.ok(problems.some((p) => p.includes("Conventional")));
  assert.ok(problems.some((p) => p.includes("README")));
});

void test("the badges package may be added, and nothing else in the package files", () => {
  const { cwd, git, write, commit } = repo();
  const lock = (own, packages = {}) =>
    JSON.stringify({ packages: { "": { devDependencies: own }, ...packages } });
  git("checkout", "-q", "upstream");
  write("package.json", JSON.stringify({ devDependencies: { chai: "1" } }));
  write("package-lock.json", lock({ chai: "1" }));
  commit("chore: packages");
  git("checkout", "-q", "-B", "work");
  const problems = () => checkSubmission({ cwd, name: "Zulu", base: "upstream" });
  const badges = { "@inkdex/extension-badges": "^1.0.0" };
  write("src/Zulu/pbconfig.ts", 'export default { version: "1.0.0-alpha.5" };\n');
  write("package.json", JSON.stringify({ devDependencies: { ...badges, chai: "1" } }));
  write(
    "package-lock.json",
    lock({ ...badges, chai: "1" }, { "node_modules/@inkdex/extension-badges": { version: "1" } }),
  );
  commit("feat(Zulu): Add badges");
  assert.deepEqual(problems(), []);
  write("package.json", JSON.stringify({ devDependencies: { ...badges, chai: "2" } }));
  commit("fix(Zulu): Change another package");
  assert.ok(problems().some((problem) => problem.includes("package.json")));
});
