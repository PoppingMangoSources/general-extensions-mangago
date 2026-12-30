import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { changedSources, checkSource, splitSource } from "../check-sources.mjs";

const HEADER =
  "// SPDX-FileCopyrightText: 2026 The Inkdex maintainers\n//\n// SPDX-License-Identifier: AGPL-3.0-or-later\n\n";
const OLD_HEADER =
  "/* SPDX-License-Identifier: GPL-3.0-or-later */\n/* Copyright © 2026 Inkdex */\n";
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  Buffer.from([0, 0, 0, 64, 0, 0, 0, 64]),
  Buffer.alloc(8),
]);
const TEST_FILE = `${HEADER}
import { type TestLogger } from "@paperback/types";

import { Demo } from "../Demo/main.js";
import sourceInfo from "../Demo/pbconfig.js";
import { TestSuite, registerDefaultTests } from "./suite.js";

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("Demo tests", logger);
  registerDefaultTests(suite, Demo, sourceInfo);

  await suite.run();
}
`;

function makeRepo(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "check-sources-"));
  const defaults = {
    "README.md": "- [Demo](https://demo.example)\n",
    "src/Demo/main.ts": `${HEADER}export const Demo = new DemoExtension();\n`,
    "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0-alpha.1", language: "en", icon: "icon.png" };\n`,
    "src/tests/Demo.ts": TEST_FILE,
  };
  for (const [name, content] of Object.entries({ ...defaults, ...files })) {
    if (content === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  fs.mkdirSync(path.join(root, "src/Demo/static"), { recursive: true });
  if (!("src/Demo/static/icon.png" in files))
    fs.writeFileSync(path.join(root, "src/Demo/static/icon.png"), PNG);
  return root;
}

const rules = (root) => checkSource(root, "Demo").map((finding) => finding.rule);
const withFile = (body) => makeRepo({ "src/Demo/parsers.ts": `${HEADER}${body}` });

void test("a minimal generated source passes", () => {
  assert.deepEqual(checkSource(makeRepo(), "Demo"), []);
});

void test("splitSource keeps code out of strings, comments and template text", () => {
  const { code, strings, comments } = splitSource(
    'const a = "console.log(1)"; // fetch(x)\nconst b = `x ${fetch(y)} z`;',
  );
  assert.ok(!code.includes("console.log"));
  assert.ok(strings.includes("console.log(1)"));
  assert.ok(comments.includes("fetch(x)"));
  assert.ok(code.includes("fetch(y)"), "template expressions stay code");
  assert.ok(!code.includes(" z`"));
});

void test("splitSource does not treat a quote inside a regex literal as a string", () => {
  const { code } = splitSource('const r = /["]/g; console.log(r);');
  assert.ok(code.includes("console.log"));
});

void test("console logging fails, but not inside a WebView script string", () => {
  assert.ok(rules(withFile("export const run = () => console.log(1);\n")).includes("console"));
  assert.ok(!rules(withFile('export const script = "console.log(1)";\n')).includes("console"));
});

void test("any fails, a typed Cheerio selection passes", () => {
  assert.ok(rules(withFile("export const f = (x: cheerio.Cheerio<any>) => x;\n")).includes("any"));
  assert.ok(
    !rules(withFile("export const f = (x: cheerio.Cheerio<AnyNode>) => x;\n")).includes("any"),
  );
});

void test("deprecated APIs fail", () => {
  assert.ok(rules(withFile("async saveCloudflareBypassCookies() {}\n")).includes("deprecated"));
  assert.ok(
    rules(withFile("const c = [SourceIntents.SEARCH_RESULTS_PROVIDING];\n")).includes("deprecated"),
  );
  assert.ok(
    !rules(withFile("const c = [SourceIntents.SEARCH_RESULT_PROVIDING];\n")).includes("deprecated"),
  );
  assert.ok(
    rules(withFile("async getManagedLibraryCollections() { return []; }\n")).includes("deprecated"),
  );
  assert.ok(
    !rules(withFile("async getManagedCollections() { return []; }\n")).includes("deprecated"),
  );
});

void test("SelectRow options is a note, items is clean", () => {
  const findings = checkSource(
    withFile('SelectRow("a", { title: "A", options: [], value: [] });\n'),
    "Demo",
  );
  assert.equal(findings.find((f) => f.rule === "select-row-options")?.level, "N");
  assert.ok(
    !rules(
      withFile('SelectRow("a", { title: "A", items: [], layout: "list", value: [] });\n'),
    ).includes("select-row-options"),
  );
});

void test("divider comments fail, ordinary comments pass", () => {
  assert.ok(rules(withFile("// ---- Section ----\nexport const a = 1;\n")).includes("divider"));
  assert.ok(
    !rules(withFile("// The API pages from zero.\nexport const a = 1;\n")).includes("divider"),
  );
});

void test("a catch that only stringifies and rethrows fails", () => {
  assert.ok(
    rules(withFile("try { a(); } catch (e) { throw new Error(String(e)); }\n")).includes(
      "rethrow-string",
    ),
  );
  assert.ok(
    !rules(
      withFile("try { a(); } catch (e) { throw new Error(`Failed ${url}`, { cause: e }); }\n"),
    ).includes("rethrow-string"),
  );
});

void test("an empty catch fails unless a comment says why", () => {
  assert.ok(rules(withFile("try { a(); } catch {}\n")).includes("empty-catch"));
  assert.ok(
    !rules(withFile("try { a(); } catch {\n  // JSON-LD is optional on this page\n}\n")).includes(
      "empty-catch",
    ),
  );
});

void test("new Array and new SubtleCrypto fail, crypto.subtle passes", () => {
  assert.ok(rules(withFile("const c = new SubtleCrypto();\n")).includes("device-global"));
  assert.ok(rules(withFile("const a = new Array(3);\n")).includes("device-global"));
  assert.ok(
    !rules(withFile("const d = await crypto.subtle.digest('SHA-256', b);\n")).includes(
      "device-global",
    ),
  );
  assert.ok(!rules(withFile('const s = "new Array(3)";\n')).includes("device-global"));
});

void test("a raw fetch fails, a fetch helper passes", () => {
  assert.ok(rules(withFile("const r = await fetch(url);\n")).includes("raw-fetch"));
  assert.ok(!rules(withFile("const r = await fetchJSON(url);\n")).includes("raw-fetch"));
});

void test("SAFE_ID_REGEX must be canonical", () => {
  assert.ok(rules(withFile("const SAFE_ID_REGEX = /[^a-z0-9]/g;\n")).includes("safe-id-regex"));
  assert.ok(
    !rules(withFile("const SAFE_ID_REGEX = /[^a-zA-Z0-9._\\-@()[\\]%?#+=/&:]/g;\n")).includes(
      "safe-id-regex",
    ),
  );
});

void test("a name used as both id and title is a note; an encoded id is not", () => {
  const notes = (body) =>
    checkSource(withFile(body), "Demo")
      .filter((f) => f.level === "N")
      .map((f) => f.rule);
  assert.ok(
    notes("const t = names.map((name) => ({ id: name, title: name }));\n").includes("name-as-id"),
  );
  assert.ok(
    !notes("const t = names.map((name) => ({ id: toId(name), title: name }));\n").includes(
      "name-as-id",
    ),
  );
});

void test("emoji in strings is a note; a star rating is not flagged", () => {
  assert.ok(rules(withFile('export const t = "🔒 Locked";\n')).includes("emoji"));
  assert.ok(!rules(withFile('export const t = "★ 8.9";\n')).includes("emoji"));
});

void test("FormState classes and re-exported types fail", () => {
  assert.ok(rules(withFile("class SearchFormState {}\n")).includes("form-state-class"));
  assert.ok(
    rules(withFile('export type { Chapter } from "@paperback/types";\n')).includes(
      "reexport-types",
    ),
  );
});

void test("the same URL constant in two files fails", () => {
  const root = makeRepo({
    "src/Demo/models.ts": `${HEADER}export const DOMAIN = "https://demo.example";\n`,
    "src/Demo/network.ts": `${HEADER}const BASE_URL = "https://demo.example/";\n`,
  });
  assert.ok(rules(root).includes("duplicate-url-constant"));
});

void test("a missing or customised test file fails", () => {
  assert.ok(rules(makeRepo({ "src/tests/Demo.ts": null })).includes("test-file"));
  assert.ok(
    rules(
      makeRepo({
        "src/tests/Demo.ts": TEST_FILE.replace(
          "sourceInfo);",
          'sourceInfo, { searchResultsProviding: { getSearchResults: [{ title: "x" }] } });',
        ),
      }),
    ).includes("test-file"),
  );
  assert.ok(
    rules(
      makeRepo({
        "src/tests/Demo.ts": TEST_FILE.replace(
          "await suite.run",
          'suite.test("x", async () => {});\n  await suite.run',
        ),
      }),
    ).includes("test-file"),
  );
});

void test("pbconfig version, language and main export are checked", () => {
  assert.ok(
    rules(
      makeRepo({
        "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0", language: "en" };\n`,
      }),
    ).includes("pbconfig-version"),
  );
  assert.deepEqual(
    rules(
      makeRepo({
        "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0", language: "en" };\n`,
      }),
    ),
    [],
  );
  assert.ok(
    rules(
      makeRepo({
        "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0-alpha.1", language: "EN" };\n`,
      }),
    ).includes("pbconfig-language"),
  );
  assert.ok(
    rules(
      makeRepo({ "src/Demo/main.ts": `${HEADER}export const DemoSource = new DemoExtension();\n` }),
    ).includes("main-export"),
  );
});

void test("a missing file, a renamed icon and an icon that is not a PNG are found", () => {
  const config = (icon) =>
    `${HEADER}export default { version: "1.0.0-alpha.1", language: "en", icon: "${icon}" };\n`;
  assert.ok(rules(makeRepo({ "src/Demo/pbconfig.ts": config("logo.png") })).includes("structure"));
  const renamed = makeRepo({
    "src/Demo/pbconfig.ts": config("logo.png"),
    "src/Demo/static/logo.png": PNG,
  });
  assert.deepEqual(rules(renamed), ["icon-name"]);
  assert.ok(rules(makeRepo({ "src/Demo/static/icon.png": "GIF89a" })).includes("icon"));
});

void test("a directory holding one file is a note", () => {
  const one = { "src/Demo/forms/settings.ts": `${HEADER}export class SettingsForm {}\n` };
  const two = { ...one, "src/Demo/forms/search.ts": `${HEADER}export class SearchForm {}\n` };
  assert.ok(rules(makeRepo(one)).includes("single-file-dir"));
  assert.ok(!rules(makeRepo(two)).includes("single-file-dir"));
});

for (const [rule, bad, good] of [
  ["parse-time-date", "const date = new Date();", "const date = new Date(item.updated);"],
  ["fan-out", "await Promise.all(cards.map(load));", "await Promise.all([a(), b()]);"],
  [
    "mixed-declarations",
    "export const a = () => 1;\nexport function b() {}",
    "export function a() {}\nexport function b() {}",
  ],
  [
    "set-state-order",
    'Application.setState("hide_adult", value);',
    'Application.setState(value, "hide_adult");',
  ],
]) {
  void test(`${rule} is a note`, () => {
    assert.ok(rules(withFile(`${bad}\n`)).includes(rule));
    assert.ok(!rules(withFile(`${good}\n`)).includes(rule));
  });
}

void test("a non-square icon and a missing README entry fail", () => {
  const wide = Buffer.from(PNG);
  wide.writeUInt32BE(128, 16);
  assert.ok(rules(makeRepo({ "src/Demo/static/icon.png": wide })).includes("icon"));
  assert.ok(rules(makeRepo({ "README.md": "nothing here\n" })).includes("readme"));
  const shown = makeRepo({
    "README.md": "| **De.mo** |\n",
    "src/Demo/pbconfig.ts": `${HEADER}export default { name: "De.mo", version: "1.0.0-alpha.1", language: "en", icon: "icon.png" };\n`,
  });
  assert.ok(!rules(shown).includes("readme"), "a README listing the display name passes");
});

void test("a missing SPDX header fails, the old one is a note", () => {
  assert.deepEqual(
    rules(makeRepo({ "src/Demo/parsers.ts": `${OLD_HEADER}export const a = 1;\n` })),
    ["reuse-header"],
  );
  assert.ok(rules(makeRepo({ "src/Demo/parsers.ts": "export const a = 1;\n" })).includes("spdx"));
});

void test("a changed source without a version bump fails against a base", () => {
  const root = makeRepo();
  const run = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  run("init", "-q");
  run("-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
  run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
  fs.appendFileSync(path.join(root, "src/Demo/main.ts"), "// changed\n");
  assert.ok(checkSource(root, "Demo", { base: "HEAD" }).some((f) => f.rule === "version-bump"));
  fs.writeFileSync(
    path.join(root, "src/Demo/pbconfig.ts"),
    `${HEADER}export default { version: "1.0.0-alpha.2", language: "en" };\n`,
  );
  assert.ok(!checkSource(root, "Demo", { base: "HEAD" }).some((f) => f.rule === "version-bump"));
});

void test("a custom test the base already had is a note, a new one fails", () => {
  const root = makeRepo();
  const run = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  const testFile = path.join(root, "src/tests/Demo.ts");
  fs.appendFileSync(testFile, 'suite.test("extra", async () => {});\n');
  run("init", "-q");
  run("-c", "user.name=t", "-c", "user.email=t@t", "add", ".");
  run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
  const level = (rule) =>
    checkSource(root, "Demo", { base: "HEAD" }).find((f) => f.rule === rule)?.level;
  assert.equal(level("test-file"), "N");
  fs.appendFileSync(testFile, 'suite.test("another", async () => {});\n');
  assert.equal(level("test-file"), "F", "a further custom case is new, so it fails");
});

void test("an undefined value inside Metadata fails; ending paging with metadata undefined passes", () => {
  const form = (body) => withFile(`class F { getSearchQueryMetadata() { return { ${body} }; } }\n`);
  assert.ok(rules(form("status: this.status || undefined")).includes("metadata-undefined"));
  assert.ok(rules(form("genres: g.length ? g : undefined")).includes("metadata-undefined"));
  assert.ok(
    rules(withFile("const r = { items, metadata: { page: next ?? undefined } };\n")).includes(
      "metadata-undefined",
    ),
  );
  assert.ok(
    !rules(withFile("const r = { items, metadata: hasMore ? { page } : undefined };\n")).includes(
      "metadata-undefined",
    ),
  );
  assert.ok(
    !rules(withFile("const c = { chapterId, title: t || undefined };\n")).includes(
      "metadata-undefined",
    ),
  );
});

void test("timers, object bodies, empty-string state, item casts and text codecs are notes", () => {
  const notes = (body) =>
    checkSource(withFile(body), "Demo")
      .filter((f) => f.level === "N")
      .map((f) => f.rule);
  assert.ok(notes("await new Promise((r) => setTimeout(r, 10));\n").includes("timer"));
  assert.ok(
    notes("scheduleRequest({ url, method: 'POST', body: { page: 0 } });\n").includes("object-body"),
  );
  assert.ok(
    !notes(
      "scheduleRequest({ url, method: 'POST', body: JSON.stringify({ page: 0 }) });\n",
    ).includes("object-body"),
  );
  assert.ok(notes('Application.setState("", KEY);\n').includes("empty-state"));
  assert.ok(notes("const m = { additionalInfo: { views: v } };\n").includes("info-label"));
  assert.ok(
    notes("const m = { additionalInfo: { ...(l ? { language: l } : {}) } };\n").includes(
      "info-label",
    ),
  );
  assert.ok(
    !notes(
      'const m = { additionalInfo: { Views: v, Type: t.find(({ id }) => id === "a")?.title ?? "" } };\n',
    ).includes("info-label"),
  );
  assert.ok(notes("const i = x as DiscoverSectionItem;\n").includes("item-cast"));
  assert.ok(notes("const t = new TextDecoder().decode(b);\n").includes("text-codec"));
});

void test("a class of only static members fails; an interceptor with instance members passes", () => {
  assert.ok(
    rules(withFile("export class Api {\n  static get(u: string) { return u; }\n}\n")).includes(
      "static-class",
    ),
  );
  assert.ok(
    !rules(
      withFile(
        "export class Demo extends PaperbackInterceptor {\n  async interceptRequest(r) { return r; }\n}\n",
      ),
    ).includes("static-class"),
  );
});

void test("a name that differs from the directory is noted, non-array capabilities fail", () => {
  const config = (body) =>
    makeRepo({
      "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0-alpha.1", ${body} };\n`,
    });
  assert.ok(rules(config('name: "De mo",')).includes("pbconfig-name"));
  assert.ok(!rules(config('name: "De.mo",')).includes("pbconfig-name"));
  assert.ok(
    rules(
      config(
        "capabilities: SourceIntents.CHAPTER_PROVIDING | SourceIntents.SEARCH_RESULT_PROVIDING,",
      ),
    ).includes("pbconfig-capabilities"),
  );
  assert.ok(
    !rules(config("capabilities: [SourceIntents.CHAPTER_PROVIDING],")).includes(
      "pbconfig-capabilities",
    ),
  );
});

void test("a change to src/utils selects the sources that import it", () => {
  const root = makeRepo({
    "src/Other/pbconfig.ts": "x\n",
    "src/Other/main.ts": "x\n",
    "src/Demo/parsers.ts": `${HEADER}import { getState } from "../utils/state";\n`,
  });
  const run = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      stdio: "ignore",
    });
  run("init", "-q");
  run("add", ".");
  run("commit", "-qm", "base");
  fs.mkdirSync(path.join(root, "src/utils"), { recursive: true });
  fs.writeFileSync(path.join(root, "src/utils/state.ts"), "export const getState = 1;\n");
  assert.deepEqual(changedSources(root, "HEAD"), ["Demo"]);
});

void test("empty cover literals fail, while real URLs, computed fallbacks and script strings pass", () => {
  assert.ok(rules(withFile('const item = {imageUrl: ""};')).includes("empty-image-url"));
  assert.ok(rules(withFile("const item = {thumbnailUrl: ''};")).includes("empty-image-url"));
  for (const code of [
    'const item={imageUrl:"https://demo.example/icon.png"};',
    'const item={imageUrl: cover || DOMAIN + "/icon.png"};',
    "const script='const item={imageUrl:\"\"}';",
  ])
    assert.ok(!rules(withFile(code)).includes("empty-image-url"));
});

void test("a WebView method switched off in the test file passes", () => {
  const file = TEST_FILE.replace(
    "sourceInfo);",
    "sourceInfo, {\n    chapterProviding: { getChapters: [], getChapterDetails: false },\n  });",
  );
  assert.ok(!rules(makeRepo({ "src/tests/Demo.ts": file })).includes("test-file"));
});

const GUIDELINES = [
  ["layout", "implementations/main.ts", "", "network.ts", ""],
  [
    "status-range",
    "network.ts",
    "if (response.status !== 200) throw new Error();",
    "network.ts",
    "if (response.status < 200 || response.status >= 300) throw new Error();",
  ],
  [
    "one-request-function",
    "network.ts",
    "export async function fetchJSON<T>(url: string): Promise<T> {}",
    "network.ts",
    "export async function makeRequest(request: Request): Promise<string> {}",
  ],
  [
    "network-only",
    "main.ts",
    'const a = new BasicRateLimiter("main", {});',
    "network.ts",
    'const a = new BasicRateLimiter("main", {});',
  ],
  [
    "cloudflare-status",
    "network.ts",
    "if (response.status === 403) throw new CloudflareError();",
    "network.ts",
    'if (response.headers["cf-mitigated"] === "challenge") throw new CloudflareError();',
  ],
  [
    "parser-inputs",
    "parsers.ts",
    "export function parseChapters(body: string, sourceManga: SourceManga) {}",
    "parsers.ts",
    "export function parseChapters(body: string) {}",
  ],
  [
    "main-parsing",
    "main.ts",
    "const a = JSON.parse(body);",
    "parsers.ts",
    "const a = JSON.parse(body);",
  ],
  [
    "catch-empty",
    "main.ts",
    "try { run(); } catch (error) { return { items: [] }; }",
    "main.ts",
    'try { run(); } catch (error) { throw new Error("No pages", { cause: error }); }',
  ],
  [
    "memory-cache",
    "main.ts",
    "class A {\n  private genresPromise?: Promise<Tag[]>;\n}",
    "main.ts",
    "class A {\n  private readonly genres: Tag[];\n}",
  ],
  [
    "module-let",
    "models.ts",
    "export let TAGS: Tag[] = [];",
    "models.ts",
    "export const TAGS = [];",
  ],
  [
    "form-name",
    "forms.ts",
    "class ProfileSettings extends Form {}",
    "forms.ts",
    "class ProfileSettingsForm extends Form {}",
  ],
  [
    "shared-utils",
    "forms.ts",
    'import { getState } from "../utils/state";',
    "forms.ts",
    'import { a } from "./utils";',
  ],
];

for (const [rule, badFile, bad, goodFile, good] of GUIDELINES) {
  void test(`${rule} is a note that fails a submission`, () => {
    const source = (file, body) =>
      makeRepo({
        [`src/Demo/${file}`]: `${HEADER}${body}\nexport const Demo = new DemoExtension();\n`,
      });
    const levels = (root, submission) =>
      checkSource(root, "Demo", { submission })
        .filter((finding) => finding.rule === rule)
        .map((finding) => finding.level);
    assert.ok(levels(source(badFile, bad), false).every((level) => level === "N"));
    assert.ok(levels(source(badFile, bad), true).includes("F"));
    assert.deepEqual(levels(source(goodFile, good), true), []);
  });
}
