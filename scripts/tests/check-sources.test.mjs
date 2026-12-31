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
const DEVELOPERS = 'developers: [{ name: "Demo" }]';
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
    "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0-alpha.1", language: "en", icon: "icon.png", ${DEVELOPERS} };\n`,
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
        "src/Demo/pbconfig.ts": `${HEADER}export default { version: "1.0.0", language: "en", ${DEVELOPERS} };\n`,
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
    `${HEADER}export default { version: "1.0.0-alpha.1", language: "en", icon: "${icon}", ${DEVELOPERS} };\n`;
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
  assert.ok(rules(config('name: "Demos",')).includes("pbconfig-name"));
  assert.ok(!rules(config('name: "Demo",')).includes("pbconfig-name"));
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

void test("a test file may skip a group or search for a string, but not name a title", () => {
  const withOptions = (options, before = "") =>
    rules(
      makeRepo({
        "src/tests/Demo.ts": TEST_FILE.replace(
          "sourceInfo);",
          `sourceInfo, { ${options} });`,
        ).replace("export async", `${before}export async`),
      }),
    );
  assert.deepEqual(withOptions("chapterProviding: false"), []);
  assert.deepEqual(
    withOptions(
      'searchResultsProviding: { getSearchResults: [{ title: "one" }, undefined, undefined] }',
    ),
    [],
  );
  assert.ok(withOptions("chapterProviding: { getChapters: [manga] }").includes("test-file"));
  assert.deepEqual(
    withOptions(
      "chapterProviding: { getChapters: [manga], getChapterDetails: false }",
      'const manga = { mangaId: "a" };\n',
    ),
    ["test-hardcoded"],
  );
});

void test("the test file without a header is a note", () => {
  const files = { "src/tests/Demo.ts": TEST_FILE.slice(HEADER.length) };
  assert.deepEqual(rules(makeRepo(files)), ["reuse-header"]);
});

const registering = (network, main = "") =>
  makeRepo({
    "src/Demo/network.ts": `${HEADER}${network}`,
    "src/Demo/main.ts": `${HEADER}export class DemoExtension implements ExtensionImpl<typeof pbconfig> {\n  async initialise() {\n    ${main}\n  }\n}\nexport const Demo = new DemoExtension();\n`,
  });

void test("two interceptors with one ID fail, unless the base already had them", () => {
  const pair = (id) =>
    `class A extends PaperbackInterceptor {}\nexport const limiter = new BasicRateLimiter("main", {});\nexport const a = new AInterceptor("${id}");\n`;
  assert.ok(rules(registering(pair("main"))).includes("interceptor-id"));
  assert.ok(!rules(registering(pair("interceptor"))).includes("interceptor-id"));
  const cookies = "new CookieStorageInterceptor({});\n";
  assert.ok(
    rules(registering(`export const a = ${cookies}export const b = ${cookies}`)).includes(
      "interceptor-id",
    ),
  );

  const root = registering(pair("main"));
  const run = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  run("init", "-q");
  run("add", ".");
  run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
  const level = (options) =>
    checkSource(root, "Demo", options).find((f) => f.rule === "interceptor-id")?.level;
  assert.equal(level({}), "F");
  assert.equal(level({ base: "HEAD" }), "N");
});

void test("every interceptor is registered or called, the cookies before the main one", () => {
  const network =
    'export const limiter = new BasicRateLimiter("rateLimiter", {});\nexport const cookies = new CookieStorageInterceptor({});\nexport const main = new MainInterceptor("interceptor");\n';
  const found = (main, extra = "") => rules(registering(network + extra, main));
  const all =
    "limiter.registerInterceptor(); cookies.registerInterceptor(); main.registerInterceptor();";
  assert.ok(!found(all).includes("interceptor-registered"));
  assert.ok(!found(all).includes("cookie-order"));
  assert.ok(
    found("cookies.registerInterceptor(); main.registerInterceptor();").includes(
      "interceptor-registered",
    ),
  );
  assert.ok(
    !found(
      "cookies.registerInterceptor(); main.registerInterceptor();",
      "limiter.interceptRequest(request);\n",
    ).includes("interceptor-registered"),
  );
  assert.ok(
    found(
      "limiter.registerInterceptor(); main.registerInterceptor(); cookies.registerInterceptor();",
    ).includes("cookie-order"),
  );
});

void test("the interceptor checks a response, not makeRequest", () => {
  const checks = `if (response.headers["cf-mitigated"] === "challenge") throw new CloudflareError({ url: request.url });
    if (response.status < 200 || response.status >= 300) throw new Error("failed");`;
  const network = (
    inInterceptor,
    inRequest,
  ) => `class MainInterceptor extends PaperbackInterceptor {
  override async interceptResponse(request: Request, response: Response, data: ArrayBuffer) {
    ${inInterceptor}
    return data;
  }
}
export async function makeRequest(request: Request): Promise<string> {
  const [response, buffer] = await Application.scheduleRequest(request);
  ${inRequest}
  return Application.arrayBufferToUTF8String(buffer);
}
`;
  const count = (...parts) =>
    rules(registering(network(...parts))).filter((rule) => rule === "request-checks").length;
  assert.equal(count(checks, ""), 0);
  assert.equal(count("", checks), 2, "checked in the wrong place, and not in the right one");
  assert.equal(count(checks, checks), 1);
  assert.equal(count("", ""), 1);
});

const BYPASS = (body) =>
  `class DemoExtension {\n  async cloudflareBypassCompleted(_request: Request, cookies: Cookie[]): Promise<void> {\n    ${body}\n  }\n}`;

const GUIDELINES = [
  [
    "main-implements",
    "main.ts",
    "export class DemoExtension implements Extension {}",
    "main.ts",
    "export class DemoExtension implements ExtensionImpl<typeof pbconfig> {}",
  ],
  [
    "cloudflare-url",
    "network.ts",
    'throw new CloudflareError({ url: DOMAIN, method: "GET" });',
    "network.ts",
    'throw new CloudflareError({ url: request.url, method: "GET" });',
  ],
  [
    "cloudflare-url",
    "network.ts",
    "throw new CloudflareError({ url: request.url, method: request.method });",
    "network.ts",
    'throw new CloudflareError({\n  // The API answers a GET with JSON\n  url: DOMAIN,\n  method: "GET",\n});',
  ],
  [
    "cloudflare-cookies",
    "main.ts",
    BYPASS("for (const cookie of cookies) store.setCookie(cookie);"),
    "main.ts",
    BYPASS(
      "for (const cookie of cookies) if (/^_{0,2}cf/.test(cookie.name)) store.setCookie(cookie);",
    ),
  ],
  [
    "cloudflare-cookies",
    "main.ts",
    BYPASS("cookies.forEach((cookie) => store.setCookie(cookie));"),
    "main.ts",
    BYPASS(
      "// The website ties the check to its session\n    cookies.forEach((cookie) => store.setCookie(cookie));",
    ),
  ],
  [
    "generic-state",
    "forms.ts",
    "export function getSetting<T>(key: string): T {\n  return Application.getState(key) as T;\n}",
    "forms.ts",
    'export function getTags(): Tag[] {\n  return (Application.getState("tags") as Tag[] | undefined) ?? [];\n}',
  ],
  [
    "generic-state",
    "forms.ts",
    "Application.setState(toList(value), key);",
    "forms.ts",
    'Application.setState(toList(value), "tags");',
  ],
  [
    "secure-state",
    "network.ts",
    'Application.setState(token, "accessToken");',
    "network.ts",
    'Application.setSecureState(token, "accessToken");\nApplication.setState(value, "quality");',
  ],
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

const CONFIG = (fields) =>
  `${HEADER}export default { version: "1.0.0-alpha.1", icon: "icon.png", ${fields} };\n`;
const configRules = (fields, files = {}) =>
  rules(makeRepo({ "src/Demo/pbconfig.ts": CONFIG(fields), ...files }));

void test("the name is the directory's, in PascalCase and without a TLD that was added to it", () => {
  assert.ok(!configRules('name: "Demo"').includes("pbconfig-name"));
  assert.ok(!configRules('name: "Dem"').includes("pbconfig-name"));
  for (const name of ["De mo", "De.mo", "demo", "Other"])
    assert.ok(configRules(`name: "${name}"`).includes("pbconfig-name"), name);
});

void test("developers names somebody", () => {
  assert.ok(configRules("developers: []").includes("pbconfig-developers"));
  assert.ok(configRules('name: "Demo"').includes("pbconfig-developers"));
  assert.ok(!configRules(DEVELOPERS).includes("pbconfig-developers"));
});

void test("a language tag may have a region in capitals, but not a name or a flag", () => {
  for (const tag of ["en", "pt-BR", "zh-Hans", "multi"])
    assert.ok(!configRules(`language: "${tag}"`).includes("pbconfig-language"), tag);
  for (const tag of ["English", "EN", "\u{1F1EC}\u{1F1E7}"])
    assert.ok(configRules(`language: "${tag}"`).includes("pbconfig-language"), tag);
});

void test("the description is the guide's sentence, except in another language", () => {
  const good = 'description: "Extension that pulls content from ext-website.com."';
  assert.ok(!configRules(good).includes("pbconfig-description"));
  const longer = good.replace('."', '. Turn on Hide MTL to hide the MTL."');
  assert.ok(configRules(longer).includes("pbconfig-description"));
  assert.ok(configRules('description: "Reads novels."').includes("pbconfig-description"));
  assert.ok(
    !configRules('language: "fr", description: "Lit des mangas."').includes("pbconfig-description"),
  );
});

void test("a method the app only calls with its intent needs that intent", () => {
  const main = {
    "src/Demo/main.ts": `${HEADER}class DemoExtension {\n  async getSettingsForm() {}\n}\nexport const Demo = new DemoExtension();\n`,
  };
  assert.ok(configRules("capabilities: []", main).includes("undeclared-intent"));
  assert.ok(
    !configRules("capabilities: [SourceIntents.SETTINGS_FORM_PROVIDING]", main).includes(
      "undeclared-intent",
    ),
  );
});

const submissionRules = (files) =>
  checkSource(makeRepo(files), "Demo", { submission: true })
    .filter(({ level }) => level === "F")
    .map(({ rule }) => rule);
const inFile = (name, body) => submissionRules({ [`src/Demo/${name}`]: `${HEADER}${body}` });

void test("any file but main.ts and pbconfig.ts may become a directory with its rules", () => {
  const split = { "src/Demo/parsers/a.ts": HEADER, "src/Demo/parsers/b.ts": HEADER };
  assert.ok(!submissionRules(split).includes("layout"));
  assert.ok(submissionRules({ "src/Demo/services/a.ts": HEADER }).includes("layout"));
  const dated = { "src/Demo/parsers/chapters.ts": `${HEADER}const day = new Date();\n` };
  assert.ok(rules(makeRepo(dated)).includes("parse-time-date"));
  assert.ok(rules(makeRepo(dated)).includes("single-file-dir"));
});

void test("network.ts has a rate limiter, and a header check when it offers a bypass", () => {
  const limiter = 'export const limiter = new BasicRateLimiter("main", {});\n';
  assert.ok(inFile("network.ts", "").includes("rate-limiter"));
  assert.ok(!inFile("network.ts", limiter).includes("rate-limiter"));
  const own = 'export const limiter = new MainRateLimiter("rateLimiter", {});\n';
  assert.ok(!inFile("network.ts", own).includes("rate-limiter"));

  const bypass = CONFIG("capabilities: [SourceIntents.CLOUDFLARE_BYPASS_PROVIDING]");
  const withNetwork = (body) =>
    submissionRules({
      "src/Demo/pbconfig.ts": bypass,
      "src/Demo/network.ts": `${HEADER}${limiter}${body}`,
    });
  assert.ok(withNetwork("").includes("cloudflare-check"));
  assert.ok(
    !withNetwork('if (h["cf-mitigated"] === "challenge") {}\n').includes("cloudflare-check"),
  );
});

void test("main.ts holds the class and its instance only", () => {
  const main = (extra) =>
    inFile("main.ts", `${extra}export const Demo = new DemoExtension();\n`).includes(
      "main-only-class",
    );
  assert.ok(main("function helper() {}\n"));
  assert.ok(main("const helper = () => 1;\n"));
  assert.ok(!main("export class DemoExtension {\n  async initialise() {}\n}\n"));
});

void test("models.ts holds types and constants, and they live nowhere else", () => {
  assert.ok(inFile("models.ts", "export function toId() {}\n").includes("models-logic"));
  assert.ok(
    inFile("models.ts", "export const toId = (id: string) => id;\n").includes("models-logic"),
  );
  const models = 'export type A = { id: string };\nexport const URLS = ["a"].map((a) => a);\n';
  assert.ok(!inFile("models.ts", models).some((rule) => rule.startsWith("models-")));

  assert.ok(inFile("parsers.ts", "type A = { id: string };\n").includes("models-only"));
  assert.ok(inFile("parsers.ts", "interface A {}\n").includes("models-only"));
  assert.ok(inFile("parsers.ts", "export const LIMIT = 5;\n").includes("models-only"));
  assert.ok(!inFile("parsers.ts", 'import type { A } from "./models";\n').includes("models-only"));
  assert.ok(!inFile("parsers.ts", "const TABLE = [1];\n").includes("models-only"));
  assert.ok(rules(withFile("const TABLE = [1];\n")).includes("local-constant"));
});

void test("a class needs a reason from the framework", () => {
  assert.ok(inFile("utils.ts", "export class Api {\n  get() {}\n}\n").includes("class-use"));
  assert.ok(!inFile("forms.ts", "export class AForm extends Form {\n}\n").includes("class-use"));
});

void test("settings are read through forms.ts, while network.ts may keep a token", () => {
  const read = 'const a = Application.getState("a");\n';
  assert.ok(inFile("parsers.ts", read).includes("settings-access"));
  assert.ok(!inFile("forms.ts", read).includes("settings-access"));
  assert.ok(!inFile("network.ts", read).includes("settings-access"));
});

void test("a parser with a second input is a note", () => {
  const has = (body) => rules(withFile(body)).includes("parser-parameters");
  assert.ok(has("export function parseList(body: string, page: number) {}\n"));
  assert.ok(!has("export function parseList(body: string): number {}\n"));
  assert.ok(!has("function parseTags($: CheerioAPI, selector: string) {}\n"));
});

void test("a helper used once is a note, a reused one or a parser is not", () => {
  const has = (body) => rules(withFile(body)).includes("single-use-function");
  assert.ok(has("function helper() {}\nexport function parseA() { helper(); }\n"));
  assert.ok(!has("function helper() {}\nexport function parseA() { helper(); helper(); }\n"));
  assert.ok(!has("export function parseA() {}\nexport function parseB() { parseA(); }\n"));
});

void test("a sort list that changes with the search text is noted", () => {
  const main = (parameter, body) =>
    makeRepo({
      "src/Demo/main.ts": `${HEADER}class A {\n  async getSortingOptions(${parameter}: Q) {\n    ${body}\n  }\n  async find(query: Q) {\n    return query.title;\n  }\n}`,
    });
  const conditional = main("query", "return query.title ? [RELEVANCE, ...SORTS] : SORTS;");
  assert.ok(rules(conditional).includes("sort-default"));
  assert.ok(!rules(main("_query", "return SORTS;")).includes("sort-default"));
});
