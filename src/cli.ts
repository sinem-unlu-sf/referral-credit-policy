import { writeFileSync } from "node:fs";
import { loadReferralCsv } from "./csv.js";
import { classifyAll } from "./classify.js";
import { toMarkdown } from "./report.js";

const [path, flag, out] = process.argv.slice(2);
if (!path) {
  console.error("Usage: node dist/src/cli.js <export.csv> [--markdown <out.md>]");
  process.exit(1);
}
const records = loadReferralCsv(path);
const results = classifyAll(records);
if (flag === "--markdown" && out) {
  writeFileSync(out, toMarkdown(records, results));
  console.log(`Wrote ${out}`);
} else {
  for (const c of results) console.log(`${c.referralId}  ${c.decision.padEnd(7)}  ${c.reason}`);
}
