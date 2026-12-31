#!/usr/bin/env node
// Checks the source rules that need no network. FAIL rules come from inkdex review comments
// or deprecations in @paperback/types; NOTE rules are judgement calls that merged sources
// disagree on, so they print without failing. See .claude/skills/paperback-extension/references/standards.md.
//
//   node scripts/check-sources.mjs [Name...]          check named sources (all when none given)
//   node scripts/check-sources.mjs --base <ref>       check sources changed since <ref>, and their version bump
//   node scripts/check-sources.mjs --submission <Name>  the inkdex guidelines of 2026-12 as failures
//   node scripts/check-sources.mjs --root <dir>       check another checkout (an inkdex clone, for calibration)
//   node scripts/check-sources.mjs --calibrate        count findings per rule, never fail
//   node scripts/check-sources.mjs --json             machine-readable findings

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CANONICAL_SAFE_ID = "/[^a-zA-Z0-9._\\-@()[\\]%?#+=/&:]/g";
// Every file but main.ts and pbconfig.ts may become a directory of the same name.
const SPLITTABLE = ["models", "network", "parsers", "forms", "utils"];
const TOP_LEVEL = new Set([
  "main.ts",
  "pbconfig.ts",
  "static",
  ...SPLITTABLE,
  ...SPLITTABLE.map((name) => `${name}.ts`),
]);
// Each method the app only calls when the source declares the intent beside it.
const INTENT_METHODS = {
  getChapters: /\bCHAPTER_PROVIDING\b/,
  getSearchResults: /\bSEARCH_RESULT_PROVIDING\b/,
  getDiscoverSections: /\bDISCOVER_SECTION_PROVIDING\b/,
  getSettingsForm: /\bSETTINGS_FORM_PROVIDING\b/,
  cloudflareBypassCompleted: /\bCLOUDFLARE_BYPASS_PROVIDING\b/,
};
// The header inkdex moved to on 2026-12-25, and the one our older sources still have.
const REUSE_HEADER =
  /^\/\/ SPDX-FileCopyrightText: .+\n\/\/\n\/\/ SPDX-License-Identifier: AGPL-3\.0-or-later\n/;
const OLD_HEADER = "/* SPDX-License-Identifier: GPL-3.0-or-later */";
const DEPRECATED = [
  [
    /\bsaveCloudflareBypassCookies\b/,
    "saveCloudflareBypassCookies is deprecated: use cloudflareBypassCompleted",
  ],
  [
    /\bregisterDiscoverSection\s*\(/,
    "Application.registerDiscoverSection is deprecated: return sections from getDiscoverSections",
  ],
  [
    /@paperback\/types\/lib\/compat\/0\.8/,
    "the 0.8 compat shim is a migration aid: use the native 0.9 forms",
  ],
  [
    /SourceIntents\.(MANGA_CHAPTERS|MANGA_PROGRESS|MANGA_PROGRESS_PROVIDING|DISCOVER_SECIONS|DISCOVER_SECIONS_PROVIDING|COLLECTION_MANAGEMENT|CLOUDFLARE_BYPASS_REQUIRED|SETTINGS_UI|MANGA_SEARCH|SEARCH_RESULTS_PROVIDING)\b/,
    "deprecated SourceIntents name: use the *_PROVIDING name the types recommend",
  ],
  [
    /\b(getManagedLibraryCollections|commitManagedCollectionChanges|getSourceMangaInManagedCollection|PartialLibraryItem|LibraryItemSourceLinkProposal|ManagedCollectionChangeset)\b/,
    "removed in types alpha.93: use getManagedCollections, getManagedCollectionItems and applyManagedCollectionChanges",
  ],
];

export const RULES = {
  structure: "F",
  icon: "F",
  "icon-name": "N",
  "main-export": "F",
  "main-implements": "N",
  "pbconfig-version": "F",
  "pbconfig-language": "F",
  "version-bump": "F",
  "test-file": "F",
  "test-hardcoded": "N",
  readme: "F",
  spdx: "F",
  console: "F",
  any: "F",
  deprecated: "F",
  divider: "F",
  "rethrow-string": "F",
  "empty-catch": "F",
  "device-global": "F",
  // kodama found no timers on the device, yet merged Mangago paces reads with setTimeout: verify.
  timer: "N",
  "static-class": "F",
  "pbconfig-name": "N",
  "pbconfig-description": "N",
  "pbconfig-developers": "N",
  "pbconfig-capabilities": "F",
  "undeclared-intent": "F",
  "raw-fetch": "F",
  // The toolchain's test VM labels TextDecoder/TextEncoder "provided by the app", but no device
  // probe confirms it and merged sources use Application.arrayBufferToUTF8String.
  "text-codec": "N",
  // A production crash in kodama's repository; no merged inkdex source does it.
  "metadata-undefined": "F",
  "empty-image-url": "F",
  "object-body": "N",
  "empty-state": "N",
  "info-label": "N",
  "item-cast": "N",
  "safe-id-regex": "F",
  // A note: MangaFire's CDN prefixes are safe constants in the same shape.
  "name-as-id": "N",
  // Deprecated in the types, yet niclimcy's own MangaFire (October 2026) still passes `options`
  // and flag emoji in its language picker, so these are notes until a review asks.
  "select-row-options": "N",
  emoji: "N",
  "form-state-class": "F",
  "reexport-types": "F",
  "duplicate-url-constant": "F",
  "status-range": "N",
  "parse-time-date": "N",
  "fan-out": "N",
  layout: "N",
  "single-file-dir": "N",
  "mixed-declarations": "N",
  "set-state-order": "N",
  "reuse-header": "N",
  "one-request-function": "N",
  "network-only": "N",
  "cloudflare-status": "N",
  "parser-inputs": "N",
  "main-parsing": "N",
  "catch-empty": "N",
  "memory-cache": "N",
  "module-let": "N",
  "form-name": "N",
  "shared-utils": "N",
  "rate-limiter": "N",
  // MangaFox, MangaKatana and PunkRecords merged with it, but the runtime's registerInterceptor drops
  // the first of the two, so their rate limiter does nothing.
  "interceptor-id": "F",
  "interceptor-registered": "N",
  "cookie-order": "N",
  "request-checks": "N",
  "cloudflare-check": "N",
  "cloudflare-url": "N",
  "cloudflare-cookies": "N",
  "generic-state": "N",
  "secure-state": "N",
  "main-only-class": "N",
  "models-logic": "N",
  "models-only": "N",
  // celarye reviewed Batcave's hash table and id patterns beside their functions without a comment.
  "local-constant": "N",
  "class-use": "N",
  "settings-access": "N",
  // The guide allows an input that changes how the body is read, and helpers it lists.
  "parser-parameters": "N",
  // MangaDot merged with it: its default's id leaves the list too, so the app picks again.
  "sort-default": "N",
  "single-use-function": "N",
};

// inkdex's CONTRIBUTING.md (2026-12-31) and the reviews since. Older sources break most of them, so
// they are notes until the source goes upstream.
const SUBMISSION = new Set([
  "layout",
  "status-range",
  "reuse-header",
  "one-request-function",
  "network-only",
  "cloudflare-status",
  "parser-inputs",
  "main-parsing",
  "catch-empty",
  "memory-cache",
  "module-let",
  "form-name",
  "shared-utils",
  "pbconfig-description",
  "pbconfig-name",
  "pbconfig-developers",
  "main-implements",
  "test-hardcoded",
  "rate-limiter",
  "interceptor-registered",
  "cookie-order",
  "request-checks",
  "cloudflare-check",
  "cloudflare-url",
  "cloudflare-cookies",
  "generic-state",
  "secure-state",
  "main-only-class",
  "models-logic",
  "models-only",
  "class-use",
  "settings-access",
]);

// Blanks comments and string contents so code rules cannot match inside a WebView script
// string or a comment, and vice versa. Offsets and newlines are preserved.
export function splitSource(text) {
  const code = text.split("");
  const strings = Array.from(text, (c) => (c === "\n" ? "\n" : " "));
  const comments = strings.slice();
  const blank = (i) => {
    if (code[i] !== "\n") code[i] = " ";
  };
  const braces = [];
  let i = 0;
  let lastSignificant = "";
  const regexAllowed = () =>
    lastSignificant === "" ||
    "(,=:[!&|?{};+-*%<>~^".includes(lastSignificant) ||
    /return$|typeof$|case$/.test(text.slice(Math.max(0, i - 7), i).trimEnd());

  const readQuoted = (quote) => {
    blank(i);
    i++;
    while (i < text.length && text[i] !== quote && text[i] !== "\n") {
      if (text[i] === "\\") {
        strings[i] = text[i];
        blank(i);
        i++;
      }
      strings[i] = text[i];
      blank(i);
      i++;
    }
    blank(i);
    i++;
  };

  // Reads template text up to the closing backtick or the next `${`, whose expression is code.
  const readTemplateText = () => {
    while (i < text.length && text[i] !== "`") {
      if (text[i] === "$" && text[i + 1] === "{") {
        braces.push("template");
        i += 2;
        return;
      }
      if (text[i] === "\\") {
        strings[i] = text[i];
        blank(i);
        i++;
      }
      strings[i] = text[i];
      blank(i);
      i++;
    }
    blank(i);
    i++;
  };

  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") {
        comments[i] = text[i];
        blank(i);
        i++;
      }
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i++) {
        comments[i] = text[i];
        blank(i);
      }
    } else if (c === '"' || c === "'") {
      readQuoted(c);
      lastSignificant = "a";
    } else if (c === "`") {
      blank(i);
      i++;
      readTemplateText();
      lastSignificant = "a";
    } else if (c === "/" && regexAllowed()) {
      let inClass = false;
      i++;
      while (i < text.length && text[i] !== "\n" && (inClass || text[i] !== "/")) {
        if (text[i] === "\\") i++;
        else if (text[i] === "[") inClass = true;
        else if (text[i] === "]") inClass = false;
        i++;
      }
      i++;
      lastSignificant = "a";
    } else if (c === "{") {
      braces.push("code");
      lastSignificant = c;
      i++;
    } else if (c === "}") {
      i++;
      if (braces.pop() === "template") readTemplateText();
      lastSignificant = "}";
    } else {
      if (!/\s/.test(c)) lastSignificant = /[\w$]/.test(c) ? "a" : c;
      i++;
    }
  }
  return { code: code.join(""), strings: strings.join(""), comments: comments.join("") };
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

function* matches(text, regex) {
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const global = new RegExp(regex.source, flags);
  let match;
  while ((match = global.exec(text))) {
    yield match;
    if (match[0] === "") global.lastIndex++;
  }
}

// The index of the brace that closes the first one at or after `from`.
function blockEnd(code, from) {
  let depth = 0;
  for (let i = code.indexOf("{", from); i !== -1 && i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return i;
  }
  return code.length;
}

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });

function pngSize(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 24 || buffer.toString("ascii", 1, 4) !== "PNG") return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const git = (root, ...args) => {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
};

const readVersion = (text) => text?.match(/\bversion:\s*["'`]([^"'`]+)["'`]/)?.[1];

export function checkSource(root, name, { base, submission } = {}) {
  const findings = [];
  const dir = path.join(root, "src", name);
  const add = (rule, file, line, message, level = RULES[rule]) =>
    findings.push({
      level: submission && SUBMISSION.has(rule) ? "F" : level,
      rule,
      source: name,
      file: file ? path.relative(root, file) : `src/${name}`,
      line,
      message,
    });
  // A problem the base already had is backlog, not something this change introduced: it is
  // reported as a note so it never blocks an unrelated push to the same source.
  const atBase = (rel) => (base ? git(root, "show", `${base}:${rel}`) : undefined);
  const inherited = (rel, same) => {
    const previous = atBase(rel);
    return previous !== undefined && same(previous);
  };

  const configFile = path.join(dir, "pbconfig.ts");
  const config = fs.existsSync(configFile) ? fs.readFileSync(configFile, "utf8") : undefined;
  const iconName = config?.match(/\bicon:\s*["'`]([^"'`]+)["'`]/)?.[1] ?? "icon.png";
  for (const required of ["main.ts", "pbconfig.ts", `static/${iconName}`]) {
    if (!fs.existsSync(path.join(dir, required)))
      add("structure", undefined, undefined, `missing ${required}`);
  }
  if (iconName !== "icon.png")
    add(
      "icon-name",
      configFile,
      undefined,
      `icon "${iconName}": every merged source ships static/icon.png`,
    );

  const icon = path.join(dir, "static", iconName);
  if (fs.existsSync(icon)) {
    const size = pngSize(icon);
    if (!size) add("icon", icon, undefined, "icon.png is not a PNG");
    else if (size.width !== size.height)
      add(
        "icon",
        icon,
        undefined,
        `icon is ${size.width}x${size.height}; inkdex requires a square PNG`,
      );
  }

  const mainFile = path.join(dir, "main.ts");
  if (
    fs.existsSync(mainFile) &&
    !new RegExp(`export const ${name} = new \\w+\\(`).test(fs.readFileSync(mainFile, "utf8"))
  ) {
    add(
      "main-export",
      mainFile,
      undefined,
      `main.ts must export \`export const ${name} = new ${name}Extension()\` (the const names the directory)`,
    );
  }

  const extension = fs.existsSync(mainFile)
    ? /^export class \w+Extension\b[^{]*/m.exec(splitSource(fs.readFileSync(mainFile, "utf8")).code)
    : undefined;
  if (extension && !/\bExtensionImpl<\s*typeof\s+\w+\s*>/.test(extension[0]))
    add(
      "main-implements",
      mainFile,
      undefined,
      "the class implements ExtensionImpl<typeof pbconfig>, so TypeScript checks it has every capability's methods",
    );

  if (config) {
    const version = readVersion(config);
    if (!version || !/^\d+\.\d+\.\d+(-alpha\.\d+)?$/.test(version)) {
      add(
        "pbconfig-version",
        configFile,
        undefined,
        `version ${JSON.stringify(version)} is not <major>.<minor>.<patch>, with or without -alpha.<n>`,
      );
    }
    const language = config.match(/\blanguage:\s*["'`]([^"'`]*)["'`]/)?.[1];
    if (language !== undefined && !/^(multi|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$/.test(language)) {
      add(
        "pbconfig-language",
        configFile,
        undefined,
        `language "${language}" must be an IETF tag, such as "en" or "pt-BR", or "multi"`,
      );
    }
    const displayName = config.match(/\bname:\s*["'`]([^"'`]*)["'`]/)?.[1];
    // A directory may add the TLD when two websites share a name (ExtWebsiteCom).
    if (
      displayName !== undefined &&
      !(/^[A-Z0-9][A-Za-z0-9]*$/.test(displayName) && name.startsWith(displayName))
    ) {
      add(
        "pbconfig-name",
        configFile,
        undefined,
        `name "${displayName}": use the directory's "${name}", the website's name in PascalCase without spaces or symbols`,
      );
    }
    if (!/\bdevelopers:\s*\[\s*[^\s\]]/.test(config)) {
      add(
        "pbconfig-developers",
        configFile,
        undefined,
        "developers lists the active maintainers, or Inkdex when nobody maintains the source",
      );
    }
    const description = config.match(/\bdescription:\s*["'`]([^"'`]*)["'`]/)?.[1];
    // A source for one other language describes itself in that language (#156).
    if (
      description !== undefined &&
      /^(en|multi)\b/.test(language ?? "en") &&
      !/^Extension that pulls content from [\w-]+(\.[\w-]+)+\.$/.test(description)
    ) {
      add(
        "pbconfig-description",
        configFile,
        undefined,
        `description "${description}": write "Extension that pulls content from <domain>."`,
      );
    }
    const main = fs.existsSync(mainFile) ? splitSource(fs.readFileSync(mainFile, "utf8")).code : "";
    for (const [method, intent] of Object.entries(INTENT_METHODS)) {
      if (new RegExp(`^  (?:async )?${method}\\s*\\(`, "m").test(main) && !intent.test(config))
        add(
          "undeclared-intent",
          configFile,
          undefined,
          `main.ts has ${method}, but the app never calls it without its SourceIntents capability`,
        );
    }
    const capabilities = config.match(/\bcapabilities:\s*([^\n]*)/)?.[1];
    if (capabilities !== undefined && !capabilities.trimStart().startsWith("[")) {
      add(
        "pbconfig-capabilities",
        configFile,
        undefined,
        "capabilities must be an array of SourceIntents (#230)",
      );
    }
    if (base) {
      const changed = git(
        root,
        "diff",
        "--name-only",
        base,
        "--",
        `src/${name}`,
        `src/tests/${name}.ts`,
      )?.trim();
      const previous = git(root, "show", `${base}:src/${name}/pbconfig.ts`);
      if (changed && previous !== undefined && readVersion(previous) === version) {
        add(
          "version-bump",
          configFile,
          undefined,
          `changed since ${base} but version is still ${version}: bump the alpha number`,
        );
      }
    }
  }

  const testFile = path.join(root, "src/tests", `${name}.ts`);
  if (!fs.existsSync(testFile)) {
    add(
      "test-file",
      testFile,
      undefined,
      `missing; generate it with \`npx paperback-cli test --generate ${name}\` (paperback-cli skips a source with no test file and still reports success)`,
    );
  } else {
    const text = fs.readFileSync(testFile, "utf8");
    // A note, since paperback-cli generates the file without one.
    if (!REUSE_HEADER.test(text))
      add("reuse-header", testFile, 1, "the test file needs the REUSE header as well");
    const { code } = splitSource(text);
    for (const m of matches(code, /\b(?:mangaId|chapterId)\s*:/))
      add(
        "test-hardcoded",
        testFile,
        lineOf(text, m.index),
        "a hardcoded title or chapter can disappear: pass a search string, or set the group that needs a WebView to false",
      );
    const calls = [...matches(code, /registerDefaultTests\s*\(([^)]*)\)/)];
    const args = calls[0]?.[1].split(/,(?![^{]*\})/).filter((arg) => arg.trim()) ?? [];
    // The options may switch off a group that needs a WebView or give the search a title.
    const allowed =
      args.length === 4 && /:\s*false\b|\bgetSearchResults:\s*\[\s*\{\s*title:/.test(args[3]);
    if (/\bsuite\.test\s*\(/.test(code) || calls.length !== 1 || (args.length !== 3 && !allowed)) {
      add(
        "test-file",
        testFile,
        undefined,
        "test file must be the generated baseline: one registerDefaultTests(suite, Source, sourceInfo) call, no custom cases, and options only to skip a group that needs a WebView or to search for a string",
        inherited(`src/tests/${name}.ts`, (prev) => prev === fs.readFileSync(testFile, "utf8"))
          ? "N"
          : "F",
      );
    }
  }

  // The README lists a source by its display name ("Scans.GG"), which may differ from the id.
  const readme = path.join(root, "README.md");
  const shownAs = fs.existsSync(configFile)
    ? fs.readFileSync(configFile, "utf8").match(/\bname:\s*["'`]([^"'`]*)["'`]/)?.[1]
    : undefined;
  if (fs.existsSync(readme)) {
    const text = fs.readFileSync(readme, "utf8");
    if (!text.includes(name) && !(shownAs && text.includes(shownAs)))
      add("readme", readme, undefined, `README.md does not list ${name}`);
  }

  if (!fs.existsSync(dir)) return findings;

  for (const entry of fs.readdirSync(dir)) {
    if (!TOP_LEVEL.has(entry))
      add(
        "layout",
        path.join(dir, entry),
        undefined,
        `"${entry}" is outside the guide's file set (pbconfig/main/models/network/parsers/forms/utils/static)`,
      );
  }
  for (const sub of walk(dir).map((file) => path.dirname(file))) {
    const base = path.basename(sub);
    if (SPLITTABLE.includes(base) && fs.readdirSync(sub).length === 1) {
      add("single-file-dir", sub, undefined, `${base}/ holds one file: use ${base}.ts`);
    }
  }

  const urlConstants = new Map();
  const files = walk(dir).filter((file) => file.endsWith(".ts"));
  checkWholeSource({
    add,
    dir,
    files,
    config,
    atBase: (file) => atBase(path.relative(root, file)),
  });
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const { code, strings, comments } = splitSource(text);
    const at = (index) => lineOf(text, index);
    const relative = path.relative(dir, file);

    if (!REUSE_HEADER.test(text)) {
      if (text.startsWith(OLD_HEADER))
        add("reuse-header", file, 1, "inkdex now uses the REUSE header with AGPL-3.0-or-later");
      else add("spdx", file, 1, "missing the REUSE header: copy it from another inkdex source");
    }
    for (const m of matches(code, /\b(?:imageUrl|thumbnailUrl)\s*:/)) {
      if (/^[^:]+:\s*(["'`])\1/.test(text.slice(m.index)))
        add(
          "empty-image-url",
          file,
          at(m.index),
          "the native bridge rejects empty image URLs: use an absolute site fallback or omit the card",
        );
    }
    for (const m of matches(code, /\bconsole\.(log|error|warn|info|debug)\s*\(/))
      add(
        "console",
        file,
        at(m.index),
        "remove console logging; throw errors the user needs instead",
      );
    for (const m of matches(code, /Cheerio<\s*any\s*>|:\s*any\b|\bas\s+any\b|<any>/))
      add("any", file, at(m.index), "no `any`: type it (cheerio.Cheerio<AnyNode> for selections)");
    for (const [regex, message] of DEPRECATED)
      for (const m of matches(code, regex)) add("deprecated", file, at(m.index), message);
    for (const m of matches(code, /\bSelectRow\s*\(/)) {
      let depth = 0;
      let end = m.index + m[0].length - 1;
      for (; end < code.length; end++) {
        if (code[end] === "(") depth++;
        else if (code[end] === ")" && --depth === 0) break;
      }
      const options = /\boptions\s*:/.exec(code.slice(m.index, end));
      if (options)
        add(
          "select-row-options",
          file,
          at(m.index + options.index),
          "SelectRow `options` is deprecated: use `items` with `layout`",
        );
    }
    for (const m of matches(comments, /\/\/\s*[-=*#~_]{4,}|\/\*+\s*[-=*#~_]{4,}/))
      add("divider", file, at(m.index), "no decorative divider comments");
    for (const m of matches(
      code,
      /catch\s*\(\s*(\w+)\s*\)\s*\{\s*throw\s+new\s+Error\s*\(\s*String\s*\(\s*\1\s*\)\s*\)/,
    )) {
      add(
        "rethrow-string",
        file,
        at(m.index),
        "a catch that only rethrows String(error) hides the original: delete the try/catch",
      );
    }
    // A commented empty catch around optional data (JSON-LD, a decode) is merged upstream (Roliascan).
    for (const m of matches(code, /catch\s*(\(\s*\w*\s*\))?\s*\{\s*\}/)) {
      if (!comments.slice(m.index, m.index + m[0].length).trim()) {
        add(
          "empty-catch",
          file,
          at(m.index),
          "empty catch swallows failures (and CloudflareError): rethrow, or say in a comment why the data is optional",
        );
      }
    }
    // crypto.subtle exists on the device (bridged); constructing SubtleCrypto throws.
    for (const m of matches(code, /\bnew\s+(Array|SubtleCrypto)\s*\(/)) {
      add(
        "device-global",
        file,
        at(m.index),
        `${m[0].trim()} fails lint or on the device: use Array.from or the global crypto.subtle`,
      );
    }
    for (const m of matches(code, /\bnew\s+(TextDecoder|TextEncoder)\s*\(/)) {
      add(
        "text-codec",
        file,
        at(m.index),
        "prefer Application.arrayBufferToUTF8String; a TextDecoder on the device is unverified",
      );
    }
    for (const m of matches(code, /(?<![\w.$])(setTimeout|setInterval|setImmediate)\s*\(/)) {
      add(
        "timer",
        file,
        at(m.index),
        `${m[1]} was absent on a device (kodama) though merged Mangago calls it: prefer Application.sleep(seconds) or the limiter, and verify on a device`,
      );
    }
    for (const m of matches(code, /\bclass\s+(\w+)\s*\{/)) {
      const body = code.slice(m.index + m[0].length, code.indexOf("\n}", m.index));
      if (
        /\bstatic\b/.test(body) &&
        !/^\s+(?!static\b)(private\s+|public\s+|protected\s+|readonly\s+|async\s+)*\w+\s*[(=:]/m.test(
          body,
        )
      ) {
        add(
          "static-class",
          file,
          at(m.index),
          `class ${m[1]} only holds static members: use free functions (celarye)`,
        );
      }
    }
    // Decoded structs (Chapter, SearchResultItem) and `metadata: undefined` (end of paging, used by
    // 20 merged sources) are fine; an undefined value inside a Metadata object crashes the bridge.
    const metadataSpans = [
      ...matches(code, /\bgetSearchQueryMetadata\s*\([^)]*\)[^{]*\{/),
      ...matches(code, /\bmetadata\??:\s*\{/),
    ].map((m) => {
      let depth = 0;
      let end = m.index + m[0].length - 1;
      for (; end < code.length; end++) {
        if (code[end] === "{") depth++;
        else if (code[end] === "}" && --depth === 0) break;
      }
      return [m.index, end];
    });
    // `key: undefined`, `key: x || undefined`, `key: x ?? undefined`, `key: c ? x : undefined`.
    for (const m of matches(code, /:\s*[^,;{}\n]*\bundefined\b/)) {
      if (metadataSpans.some(([start, end]) => m.index > start && m.index < end)) {
        add(
          "metadata-undefined",
          file,
          at(m.index),
          "Metadata crosses the bridge raw and an undefined value crashes the app: omit the key",
        );
      }
    }
    for (const m of matches(code, /\bbody:\s*\{/)) {
      add(
        "object-body",
        file,
        at(m.index),
        "the bridge encodes object bodies and turns 0 into false: send JSON.stringify(body)",
      );
    }
    // additionalInfo is shown on the title page (types alpha.95), keyed by its labels.
    for (const m of matches(code, /\badditionalInfo\s*[:=][^{;]*\{/)) {
      let depth = 0;
      let end = m.index + m[0].length - 1;
      for (; end < code.length; end++) {
        if (code[end] === "{") depth++;
        else if (code[end] === "}" && --depth === 0) break;
      }
      const span = code.slice(m.index + m[0].length - 1, end + 1);
      // Skip `({ id }) =>` parameters and `${value}` interpolations.
      const label = /(?<![($])\{\s*([a-z]\w*)\s*(?=[:,}])|,\s*([a-z]\w*)\s*(?=:)/.exec(span);
      if (label) {
        add(
          "info-label",
          file,
          at(m.index),
          `additionalInfo key "${label[1] ?? label[2]}" is shown to readers: use a Title Case label`,
        );
      }
    }
    for (const m of matches(text, /\bsetState\(\s*["'`]{2}\s*,/)) {
      add(
        "empty-state",
        file,
        at(m.index),
        'clear a setting with setState(undefined, key), not "" (celarye, #196)',
      );
    }
    for (const m of matches(code, /\bas\s+DiscoverSectionItem\b/)) {
      add(
        "item-cast",
        file,
        at(m.index),
        "build the exact DiscoverSectionItem variant; a cast hides fields the app ignores",
      );
    }
    for (const m of matches(
      code,
      /(?<![\w.$])(fetch|XMLHttpRequest)\s*\(|\bnew\s+XMLHttpRequest\b/,
    ))
      add(
        "raw-fetch",
        file,
        at(m.index),
        "route every request through Application.scheduleRequest",
      );
    for (const m of matches(text, /SAFE_ID_REGEX\s*=\s*(\/.+\/[a-z]*)\s*;/)) {
      if (m[1] !== CANONICAL_SAFE_ID)
        add(
          "safe-id-regex",
          file,
          at(m.index),
          `SAFE_ID_REGEX must be byte-identical to ${CANONICAL_SAFE_ID}`,
        );
    }
    for (const m of matches(code, /\{\s*id:\s*([a-z]\w*)\s*,\s*title:\s*\1\s*\}/))
      add(
        "name-as-id",
        file,
        at(m.index),
        `"${m[1]}" is both the id and the title: the app rejects an id with characters outside SAFE_ID_REGEX, so encode or sanitise a site's names and assert the form with test/unit/helpers/ids.ts`,
      );
    for (const m of matches(
      strings,
      /\p{Emoji_Presentation}|\p{Regional_Indicator}|\p{Extended_Pictographic}️/u,
    )) {
      add(
        "emoji",
        file,
        at(m.index),
        `emoji "${m[0]}" in a string: write functional text (Locked, English); ★ beside a number is fine`,
      );
    }
    for (const m of matches(code, /\bclass\s+\w*FormState\b/))
      add(
        "form-state-class",
        file,
        at(m.index),
        "the FormState class pattern is no longer accepted: keep state in the form",
      );
    for (const m of matches(
      text,
      /export\s+(type\s+)?(\{[^}]*\}|\*)\s+from\s+["']@paperback\/types["']/,
    ))
      add(
        "reexport-types",
        file,
        at(m.index),
        "do not re-export @paperback/types: import them directly",
      );
    for (const m of matches(
      text,
      /\bconst\s+[A-Z][A-Z0-9_]*\s*=\s*["'`](https?:\/\/[^"'`$]+)["'`]/,
    )) {
      const url = m[1].replace(/\/$/, "");
      urlConstants.set(url, [...(urlConstants.get(url) ?? []), `${relative}:${at(m.index)}`]);
    }
    for (const m of matches(code, /status\s*!==?\s*200\b/))
      add(
        "status-range",
        file,
        at(m.index),
        "the interceptor accepts the whole 2xx range: `status < 200 || status >= 300`",
      );
    checkGuidelines({ add, file, relative, text, code, comments, at });
    if (roleOf(relative) === "parsers") {
      for (const m of matches(code, /\bDate\.now\s*\(|\bnew\s+Date\s*\(\s*\)/))
        add(
          "parse-time-date",
          file,
          at(m.index),
          "a parse-time date re-sorts the list on every refresh: use the site's date or a persisted anchor",
        );
    }
    for (const m of matches(code, /Promise\.all\s*\(\s*[\w.$]+\s*\.map\s*\(/))
      add(
        "fan-out",
        file,
        at(m.index),
        "Promise.all over a mapped list: confirm this is not one detail request per card",
      );
    const arrow = /^export\s+const\s+\w+\s*=\s*(async\s*)?\(/m.test(code);
    const declared = /^export\s+(async\s+)?function\s+\w+/m.test(code);
    if (arrow && declared)
      add(
        "mixed-declarations",
        file,
        undefined,
        "mixes exported arrow constants and function declarations: keep one form per file",
      );
    for (const m of matches(
      text,
      /\bsetState\(\s*["'`]([a-z][\w-]*_[\w-]*)["'`]\s*,\s*(?!["'`])/,
    )) {
      add(
        "set-state-order",
        file,
        at(m.index),
        `setState("${m[1]}", …) looks like key-first: the signature is setState(value, key)`,
      );
    }
  }
  for (const [url, places] of urlConstants) {
    if (places.length > 1)
      add(
        "duplicate-url-constant",
        path.join(dir, places[0].split(":")[0]),
        undefined,
        `${url} is defined in ${places.join(", ")}: define it once in models.ts`,
      );
  }
  return findings;
}

// "parsers.ts" and "parsers/chapters.ts" have the same role.
const roleOf = (relative) => relative.split(path.sep)[0].replace(/\.ts$/, "");

// The parts of inkdex's CONTRIBUTING.md that need every file of the source.
function checkWholeSource({ add, dir, files, config, atBase }) {
  const parts = files.map((file) => {
    const text = fs.readFileSync(file, "utf8");
    return { file, role: roleOf(path.relative(dir, file)), text, ...splitSource(text) };
  });
  const network = parts.filter(({ role }) => role === "network");
  if (network.length) {
    if (!network.some(({ code }) => /\bnew\s+\w*RateLimiter\s*\(/.test(code)))
      add(
        "rate-limiter",
        network[0].file,
        undefined,
        "requests are always rate limited: export a BasicRateLimiter from network.ts",
      );
    if (
      /\bCLOUDFLARE_BYPASS_PROVIDING\b/.test(config ?? "") &&
      !network.some(({ strings }) => strings.includes("cf-mitigated"))
    )
      add(
        "cloudflare-check",
        network[0].file,
        undefined,
        'the source offers a Cloudflare bypass, but the interceptor never checks the "cf-mitigated" header',
      );
    checkInterceptors({ add, network });
  }

  const all = parts.map(({ code }) => code).join("\n");
  checkRegistrations({ add, parts, all, atBase });
  for (const { file, code } of parts) {
    for (const m of matches(code, /^(export\s+)?(?:async\s+)?function\s+(\w+)/m)) {
      const [, exported, name] = m;
      // What the guide asks for by name: a parser per response, makeRequest, setting accessors.
      if (exported && /^(?:(?:parse|get|set)[A-Z]\w*|makeRequest)$/.test(name)) continue;
      const uses = [...matches(all, new RegExp(`(?<![\\w.])${name}\\b`))].length;
      if (uses === 2)
        add(
          "single-use-function",
          file,
          lineOf(code, m.index),
          `${name} is used once: write it where it is used, unless that is harder to read`,
        );
    }
  }
}

// Requests are checked in interceptResponse, which also sees the images the app loads itself.
function checkInterceptors({ add, network }) {
  let checksStatus = false;
  for (const { file, text, code } of network) {
    const spans = [...matches(code, /\binterceptResponse\s*\(/)].map((m) => [
      m.index,
      blockEnd(code, m.index),
    ]);
    const inside = (index) => spans.some(([start, end]) => index > start && index < end);
    const status = [...matches(code, /\b\w*[rR]esponse\w*\.status\b|\bstatus\s*(?:[<>]|[!=]==?)/)];
    checksStatus ||= status.some((m) => inside(m.index));
    const outside = [...status, ...matches(text, /["'`]cf-mitigated["'`]/)].find(
      (m) => !inside(m.index),
    );
    if (outside)
      add(
        "request-checks",
        file,
        lineOf(text, outside.index),
        "the interceptor's interceptResponse checks the status and the Cloudflare challenge, which covers images too; makeRequest only sends and decodes",
      );
  }
  if (!checksStatus)
    add(
      "request-checks",
      network[0].file,
      undefined,
      "no interceptResponse throws for a status outside 200 to 299, so failed images and requests go unnoticed",
    );
}

function checkRegistrations({ add, parts, all, atBase }) {
  const ids = new Map();
  const names = { cookies: [], interceptors: [] };
  for (const { file, text, code } of parts) {
    for (const m of matches(
      code,
      /(?:\b(\w+)\s*=\s*)?\bnew\s+(\w*(?:RateLimiter|Interceptor))\s*\(/,
    )) {
      const [, variable, className] = m;
      const isCookies = className === "CookieStorageInterceptor";
      const id = isCookies
        ? "cookie_store"
        : /^\s*["'`]([^"'`]+)["'`]/.exec(text.slice(m.index + m[0].length))?.[1];
      if (id && ids.has(id)) {
        add(
          "interceptor-id",
          file,
          lineOf(text, m.index),
          `${className} has the ID "${id}" of ${String(ids.get(id))}: registering one removes the other, so only the last works`,
          atBase(file)?.includes(text.slice(m.index, text.indexOf("\n", m.index))) ? "N" : "F",
        );
      }
      ids.set(id, className);
      if (!variable) continue;
      // Another interceptor may pass requests to a limiter itself, as MangaHere does.
      if (!new RegExp(`\\b${variable}\\.(?:registerInterceptor|interceptRequest)\\(`).test(all))
        add(
          "interceptor-registered",
          file,
          lineOf(text, m.index),
          `initialise never registers ${variable}, so it does nothing`,
        );
      if (isCookies) names.cookies.push(variable);
      else if (!className.endsWith("RateLimiter")) names.interceptors.push(variable);
    }
  }
  for (const { file, code } of parts.filter(({ role }) => role === "main")) {
    const position = (variable) =>
      code.search(new RegExp(`\\b${variable}\\.registerInterceptor\\(`));
    const first = Math.min(...names.interceptors.map(position).filter((index) => index !== -1));
    for (const variable of names.cookies) {
      if (position(variable) > first)
        add(
          "cookie-order",
          file,
          lineOf(code, position(variable)),
          `register ${String(variable)} before the main interceptor`,
        );
    }
  }
}

// The parts of inkdex's CONTRIBUTING.md that can be read off one file.
function checkGuidelines({ add, file, relative, text, code, comments, at }) {
  const note = (rule, regex, message, from = code) => {
    for (const m of matches(from, regex)) add(rule, file, at(m.index), message);
  };
  const role = roleOf(relative);

  if (role === "network") {
    note(
      "one-request-function",
      /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|const)\s+(?!makeRequest\b)\w+[^\n]*(?:\([^\n]*|=>)[^\n]*Promise</,
      "makeRequest(request): Promise<string> is the only function that sends requests",
    );
    note(
      "cloudflare-status",
      /status\s*===?\s*(?:403|503)\b/,
      "a challenge is only the cf-mitigated header: 403 and 503 are not reliable (celarye, #309)",
    );
  } else {
    note(
      "network-only",
      /\bscheduleRequest\s*\(|\bnew\s+(?:BasicRateLimiter|CookieStorageInterceptor)\s*\(/,
      "requests, the rate limiter and the interceptors live in network.ts",
    );
  }
  if (role === "parsers") {
    note(
      "parser-inputs",
      /\b(?:sourceManga|SourceManga|makeRequest|setState)\b/,
      "a parser takes only the response body: main.ts adds the title, chapter and page, and sends requests",
    );
  }
  if (role === "parsers") {
    note(
      "parser-parameters",
      /^export\s+(?:async\s+)?function\s+parse\w*\s*\([^(),]*,\s*\w[^)]*\)/m,
      "a parser takes only the response body, unless another value changes how it has to be read",
    );
  }
  if (role === "main") {
    note(
      "sort-default",
      /\bgetSortingOptions\s*\((?:(?!\n {2}\})[\s\S])*?\.title\b/,
      "the app keeps its first sort once there is text: list the search default first always",
    );
  }
  if (role === "models") {
    note(
      "models-logic",
      /^(?:export\s+)?(?:async\s+)?function\s+\w+|^(?:export\s+)?const\s+\w+[^=\n]*=\s*(?:async\s*)?(?:\([^()]*\)|\w+)\s*(?::[^=\n]+)?=>/m,
      "models.ts holds types and constants, no logic",
    );
  } else if (role !== "pbconfig") {
    note(
      "models-only",
      /^(?:(?:export\s+)?(?:type\s+\w+(?:<[^=\n]*>)?\s*=|interface\s+\w+)|export\s+const\s+[A-Z][A-Z0-9_]*\b)/m,
      "types and constants live in models.ts",
    );
    note(
      "local-constant",
      /^const\s+[A-Z][A-Z0-9_]*\b/m,
      "constants live in models.ts; a table or pattern beside its only function passed review (#309)",
    );
  }
  if (role === "main") {
    note(
      "main-only-class",
      /^(?:export\s+)?(?:async\s+)?function\s+\w+|^(?:export\s+)?const\s+[a-z]\w*\s*[:=]/m,
      "main.ts holds the extension class and its instance, nothing else",
    );
  }
  for (const m of matches(code, /\bnew\s+CloudflareError\s*\(\s*\{/)) {
    const end = blockEnd(code, m.index);
    if (comments.slice(m.index, end).trim()) continue;
    const url = /\burl:\s*([^\s,}]+)/.exec(code.slice(m.index, end))?.[1];
    const method = /\bmethod:\s*([^\s,}]+)/.exec(text.slice(m.index, end))?.[1];
    if ((url && !/^\w*[rR]eq\w*\.url$/.test(url)) || (method && !/^["'`]GET["'`]$/.test(method)))
      add(
        "cloudflare-url",
        file,
        at(m.index),
        "a CloudflareError asks for a GET of the failed request's own url, since another page may show no challenge; a comment says why when that url can't show it",
      );
  }
  for (const m of matches(code, /\bcloudflareBypassCompleted\s*\([^)]*\)[^{;]*\{/)) {
    const start = m.index + m[0].length - 1;
    const body = text.slice(start, blockEnd(code, start));
    if (/\bsetCookie\s*\(/.test(body) && !/cf/.test(body) && !/\/\//.test(body))
      add(
        "cloudflare-cookies",
        file,
        at(m.index),
        "save only the Cloudflare cookies (/^_{0,2}cf/), or say in a comment which others the website needs",
      );
  }
  note(
    "generic-state",
    /\bApplication\.(?:get(?:Secure)?State\s*\(\s*[a-z]\w*\s*\)|set(?:Secure)?State\s*\((?:[^;()]|\([^()]*\))*,\s*[a-z]\w*\s*\))/,
    "no generic helper around the state: write a get and a set function for each value",
  );
  note(
    "secure-state",
    /\bsetState\s*\([^;]*?["'`][^"'`;]*(?:token|password|secret|credential)[^"'`;]*["'`]\s*,?\s*\)/i,
    "save login tokens and passwords with setSecureState",
    text,
  );
  if (role !== "forms" && role !== "network") {
    note(
      "settings-access",
      /\bApplication\.[gs]etState\s*\(/,
      "read and save a setting only through its get and set function in forms.ts",
    );
  }
  note(
    "class-use",
    /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+\w+(?:<[^{]*>)?\s*\{/m,
    "classes are only for the extension, interceptors and forms: use functions",
  );
  if (role === "main") {
    note(
      "main-parsing",
      /\bJSON\.parse\s*\(|\bcheerio\.load\s*\(/,
      "main.ts does not parse: pass the body to a parser",
    );
  }
  note(
    "catch-empty",
    /catch\s*(?:\([^)]*\)\s*)?\{\s*return\s*(?:\[\s*\]|\{\s*items:\s*\[\s*\]|undefined|;|\})/,
    "errors reach the app: never catch one to return an empty result",
  );
  note(
    "memory-cache",
    /^\s+(?:private\s+|readonly\s+)+\w*(?:[cC]ache\w*|Promise)\b|\?\?=\s*(?:fetch|makeRequest)\w*\(/m,
    "no in-memory cache: celarye wants caching in the toolchain, not in an extension (#309)",
  );
  note("module-let", /^(?:export\s+)?let\s+\w+/m, "no global variable (niclimcy, #298)");
  note(
    "form-name",
    /\bclass\s+(?!\w*Form\b)\w+\s+extends\s+(?:AdvancedSearch)?Form\b/,
    "a form class ends in Form (niclimcy, #298)",
  );
  note(
    "shared-utils",
    /from\s+["'](?:\.\.\/)+utils\//,
    "src/utils is not shared with inkdex: move what the source needs into the source",
    text,
  );
}

export function listSources(root) {
  const src = path.join(root, "src");
  return fs
    .readdirSync(src)
    .filter(
      (entry) =>
        !["tests", "utils"].includes(entry) && fs.existsSync(path.join(src, entry, "pbconfig.ts")),
    )
    .sort((a, b) => a.localeCompare(b));
}

export function changedSources(root, base) {
  const names = (git(root, "diff", "--name-only", base, "--", "src") ?? "").split("\n");
  names.push(
    ...(git(root, "ls-files", "--others", "--exclude-standard", "--", "src") ?? "").split("\n"),
  );
  const all = new Set(listSources(root));
  const changed = new Set();
  for (const name of names) {
    const parts = name.split("/");
    if (parts[0] !== "src") continue;
    const candidate = parts[1] === "tests" ? parts[2]?.replace(/\.ts$/, "") : parts[1];
    if (candidate && all.has(candidate)) changed.add(candidate);
  }
  // A change to shared code is a change to every source that imports it.
  if (names.some((name) => name.startsWith("src/utils/"))) {
    for (const source of all) {
      const files = walk(path.join(root, "src", source)).filter((file) => file.endsWith(".ts"));
      if (files.some((file) => /from\s+["'](\.\.\/)+utils\//.test(fs.readFileSync(file, "utf8")))) {
        changed.add(source);
      }
    }
  }
  return [...changed].sort((a, b) => a.localeCompare(b));
}

function main(argv) {
  const args = { names: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base") args.base = argv[++i];
    else if (argv[i] === "--root") args.root = argv[++i];
    else if (argv[i] === "--calibrate") args.calibrate = true;
    else if (argv[i] === "--submission") args.submission = true;
    else if (argv[i] === "--json") args.json = true;
    else args.names.push(argv[i]);
  }
  const root = path.resolve(args.root ?? path.join(import.meta.dirname, ".."));
  const names = args.names.length
    ? args.names
    : args.base
      ? changedSources(root, args.base)
      : listSources(root);
  const findings = names.flatMap((name) => checkSource(root, name, args));

  if (args.calibrate) {
    const counts = {};
    for (const finding of findings) (counts[finding.rule] ??= new Set()).add(finding.source);
    console.log(`Calibration over ${names.length} sources in ${root}`);
    for (const rule of Object.keys(RULES)) {
      const hit = counts[rule] ? [...counts[rule]] : [];
      console.log(
        `  ${RULES[rule]} ${rule.padEnd(24)} ${String(hit.length).padStart(3)}  ${hit.join(" ")}`,
      );
    }
    return 0;
  }
  if (args.json) {
    console.log(JSON.stringify(findings, null, 2));
  } else {
    for (const f of findings) {
      console.log(
        `${f.level === "F" ? "FAIL" : "NOTE"} ${f.source} [${f.rule}] ${f.file}${f.line ? `:${f.line}` : ""}: ${f.message}`,
      );
    }
    const failed = findings.filter((f) => f.level === "F").length;
    console.log(
      `${names.length} source(s) checked: ${failed} failure(s), ${findings.length - failed} note(s).`,
    );
  }
  return findings.some((f) => f.level === "F") ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
