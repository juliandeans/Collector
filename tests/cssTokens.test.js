import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve("src");
const FONT_SCALE = new Set([10, 11, 12, 13, 14, 16]);
const SPACE_SCALE = new Set([2, 4, 6, 8, 10, 12, 14, 16, 20, 24]);
const DECL = /(?:^|[;{\s])(font-size|margin(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|gap|row-gap|column-gap)\s*:\s*([^;}]+)/g;
const PX = /(?<![\w.-])(\d+)px\b/g;

export function findViolations(css) {
  const out = [];
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, prop, value] of css.matchAll(DECL)) {
    const scale = prop === "font-size" ? FONT_SCALE : SPACE_SCALE;
    for (const [raw, n] of value.matchAll(PX)) {
      if (scale.has(Number(n))) out.push(`${prop}: ${raw}`);
    }
  }
  return out;
}

function styleSources(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...styleSources(p));
    else if (/\.(svelte|css)$/.test(entry.name) && !p.endsWith(path.join("lib", "tokens.css"))) files.push(p);
  }
  return files;
}

function styleOf(file) {
  const text = fs.readFileSync(file, "utf8");
  if (file.endsWith(".css")) return text;
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
}

test("flags only scale values", () => {
  assert.deepEqual(findViolations(".a { padding: 9px 12px; }"), ["padding: 12px"]);
});

test("ignores negative and non-scale values", () => {
  assert.deepEqual(findViolations(".a { margin-top: -4px; margin: 0 1px 3px 18px; gap: 0; }"), []);
});

test("font-size scale", () => {
  assert.deepEqual(findViolations(".a { font-size: 15px; } .b { font-size: 9px; } .c { font-size: 12px; }"), ["font-size: 12px"]);
});

test("token references are not violations", () => {
  assert.deepEqual(findViolations(".a { padding: var(--space-6) var(--space-10); font-size: var(--font-size-md); }"), []);
});

test("ignores tokens.css", () => {
  assert.ok(!styleSources(SRC).some((f) => f.endsWith(path.join("lib", "tokens.css"))));
});

test("every entry imports tokens.css", () => {
  for (const entry of ["main.js", "reader-main.js", "settings-main.js"]) {
    const text = fs.readFileSync(path.join(SRC, entry), "utf8");
    assert.match(text, /import ['"]\.\/lib\/tokens\.css['"]/, entry);
  }
});

test("no raw scale values in component styles", () => {
  const report = [];
  for (const file of styleSources(SRC)) {
    const v = findViolations(styleOf(file));
    if (v.length) report.push(`${path.relative(SRC, file)}: ${v.join(", ")}`);
  }
  assert.deepEqual(report, []);
});
