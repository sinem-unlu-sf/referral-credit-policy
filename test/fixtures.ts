import { loadReferralCsv } from "../src/csv.js";
import type { ReferralRecord } from "../src/types.js";

export const CSV_PATH = "data/referral-credit-export-2026-08-to-10.csv";
export const records = loadReferralCsv(CSV_PATH);

export function byId(id: string): ReferralRecord {
  const r = records.find((x) => x.referral_id === id);
  if (!r) throw new Error(`No record ${id}`);
  return r;
}
