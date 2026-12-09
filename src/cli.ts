import { writeFileSync } from "node:fs";
import { loadReferralCsv } from "./csv.js";
import { classifyAll } from "./classify.js";
import { toMarkdown } from "./report.js";
import { DEFAULT_VERIFICATIONS_PATH, loadVerifications } from "./verifications.js";

const args = process.argv.slice(2);
const path = args[0];
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!path) {
  console.error("Usage: node dist/src/cli.js <export.csv> [--verifications <file.json>] [--markdown <out.md>]");
  process.exit(1);
}
const records = loadReferralCsv(path);
const ctx = loadVerifications(opt("--verifications") ?? DEFAULT_VERIFICATIONS_PATH);
const results = classifyAll(records, undefined, ctx);
const out = opt("--markdown");
if (out) {
  writeFileSync(out, toMarkdown(records, results));
  console.log(`Wrote ${out}`);
} else {
  for (const c of results) {
    console.log(`${c.referralId}  ${c.decision.padEnd(7)}  ${c.reason}`);
    for (const p of c.pendingChecks) console.log(`           pending: ${p}`);
    for (const d of c.dataIssues) console.log(`           data issue: ${d}`);
  }
}
