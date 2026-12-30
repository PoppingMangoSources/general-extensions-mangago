// platform.md is what an agent reads instead of the SDK, so it must name everything the installed
// @paperback/types offers a source. A types update that adds something fails here until the file
// describes it.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TYPES = path.join(ROOT, "node_modules/@paperback/types/lib");
const PLATFORM = fs.readFileSync(
  path.join(ROOT, ".claude/skills/paperback-extension/references/platform.md"),
  "utf8",
);

const declarations = fs
  .readdirSync(TYPES, { recursive: true })
  .filter((file) => file.endsWith(".d.ts") && !file.includes("compat"))
  .map((file) => fs.readFileSync(path.join(TYPES, file), "utf8"))
  .join("\n");

const members = (kind, name) => {
  const body = declarations.match(new RegExp(`${kind} ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`))?.[1];
  assert.ok(body, `${kind} ${name} is not in @paperback/types: its code moved, so fix this test`);
  return [...body.matchAll(/^ {4}(?:readonly )?(\w+)\??(?: =|:|\()/gm)].map((match) => match[1]);
};

const undocumented = (names) => {
  assert.ok(names.length, "nothing read from @paperback/types: its code moved, so fix this test");
  return names.filter((name) => !new RegExp(`\\b${name}\\b`).test(PLATFORM));
};

const DEPRECATED = new Set(
  [...declarations.matchAll(/@deprecated[^*]*\*\/\s+(\w+) =/g)].map((match) => match[1]),
);

void test("platform.md names every capability, Discover section and MangaInfo field", () => {
  const capabilities = members("enum", "SourceIntents").filter((name) => name !== "NONE");
  assert.deepEqual(undocumented(capabilities.filter((name) => !DEPRECATED.has(name))), []);
  assert.deepEqual(undocumented(members("enum", "DiscoverSectionType")), []);
  assert.deepEqual(undocumented(members("interface", "MangaInfo")), []);
});

void test("platform.md names every form row and section", () => {
  const rows = [...declarations.matchAll(/export declare function (\w+(?:Row|Section))\b/g)];
  assert.deepEqual(undocumented([...new Set(rows.map((match) => match[1]))]), []);
});
