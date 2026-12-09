import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { CSV_PATH } from "./fixtures.js";

// Every referral ID and every identifier quoted in the docs must exist in the export.
const csv = readFileSync(CSV_PATH, "utf8");
const docs = ["README.md", ...["rules", "examples"].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`))]
  .filter((f) => f.endsWith(".md"));

const PATTERNS = [
  /REF-\d{5}/g,
  /\bcus_[A-Za-z0-9]+/g,
  /\bdvc_[A-Za-z0-9]+/g,
  /\bin_[A-Za-z0-9]+/g,
  /\b(?:Xt93|Pm42)[A-Za-z0-9]+/g,
  /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g,
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b/g,
];

for (const file of docs) {
  test(`${file} quotes only values present in the CSV`, () => {
    const text = readFileSync(file, "utf8");
    for (const re of PATTERNS) {
      for (const m of text.match(re) ?? []) assert.ok(csv.includes(m), `${file}: "${m}" not in CSV`);
    }
  });
}

test("every rule document is referenced by a signal or the default rule", async () => {
  const { SIGNALS } = await import("../src/signals/index.js");
  const linked = new Set(SIGNALS.map((s) => s.ruleDoc));
  for (const f of readdirSync("rules").filter((f) => f.endsWith(".md"))) {
    if (f.startsWith("00-") || f.startsWith("09-")) continue; // overview + default APPROVE rule
    assert.ok(linked.has(`rules/${f}`), `rules/${f} has no signal`);
  }
});
