import { readFileSync } from "node:fs";
import type { ReferralRecord } from "./types.js";

/** Parse one CSV line, honouring double-quoted fields. */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseReferralCsv(text: string): ReferralRecord[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim() !== "");
  const [headerLine, ...rows] = lines;
  if (!headerLine) throw new Error("CSV is empty");
  const header = parseLine(headerLine);
  return rows.map((line, i) => {
    const cells = parseLine(line);
    if (cells.length !== header.length) {
      throw new Error(`Row ${i + 2}: expected ${header.length} columns, got ${cells.length}`);
    }
    return Object.fromEntries(header.map((h, j) => [h, cells[j]!.trim()])) as unknown as ReferralRecord;
  });
}

export function loadReferralCsv(path: string): ReferralRecord[] {
  return parseReferralCsv(readFileSync(path, "utf8"));
}
