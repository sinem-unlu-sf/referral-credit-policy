import { createClient } from "@supabase/supabase-js";
import { loadReferralCsv } from "./csv.js";
import { decideAll, type ReferralDecision } from "./decision.js";
import { DEFAULT_VERIFICATIONS_PATH, loadVerifications } from "./verifications.js";

/**
 * Load every referral in a CSV export into public.referrals, evaluate it, and upsert one
 * row per referral_id into public.referral_credit_decisions. Re-running replaces each row instead of duplicating it.
 *
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY in the environment (e.g. `node --env-file=.env.local`).
 */
const TABLE = "referral_credit_decisions";
const BATCH = 500;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Run with --env-file=.env.local`);
  return v;
}

async function main() {
  const [csvPath, ...rest] = process.argv.slice(2);
  if (!csvPath) throw new Error("Usage: node --env-file=.env.local dist/src/store.js <export.csv> [--verifications file]");
  const vi = rest.indexOf("--verifications");
  const verification = loadVerifications(vi >= 0 ? rest[vi + 1] : DEFAULT_VERIFICATIONS_PATH);

  const records = loadReferralCsv(csvPath);
  const decisions = decideAll(records, { verification });

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // The referral records the webhook compares against. Upsert keeps re-runs duplicate-free.
  for (let i = 0; i < records.length; i += BATCH) {
    const chunk = records.slice(i, i + BATCH).map((r) => ({ ...r, updated_at: new Date().toISOString() }));
    const { error } = await db.from("referrals").upsert(chunk, { onConflict: "referral_id" });
    if (error) throw new Error(`Referral upsert failed at rows ${i}-${i + chunk.length - 1}: ${error.message}`);
  }

  for (let i = 0; i < decisions.length; i += BATCH) {
    const chunk: ReferralDecision[] = decisions.slice(i, i + BATCH);
    const { error } = await db.from(TABLE).upsert(chunk, { onConflict: "referral_id" });
    if (error) throw new Error(`Upsert failed at rows ${i}-${i + chunk.length - 1}: ${error.message}`);
  }

  // Verify: every referral in the export has exactly one stored row, with the decision we computed.
  const ids = decisions.map((d) => d.referral_id);
  const stored = new Map<string, { decision: string; reason_code: string }>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const { data, error } = await db
      .from(TABLE)
      .select("referral_id, decision, reason_code")
      .in("referral_id", ids.slice(i, i + BATCH));
    if (error) throw new Error(`Read-back failed: ${error.message}`);
    for (const row of data ?? []) {
      if (stored.has(row.referral_id)) throw new Error(`Duplicate stored row for ${row.referral_id}`);
      stored.set(row.referral_id, row);
    }
  }
  const mismatched = decisions.filter((d) => {
    const s = stored.get(d.referral_id);
    return !s || s.decision !== d.decision || s.reason_code !== d.reason_code;
  });
  if (mismatched.length) throw new Error(`Stored rows differ for: ${mismatched.map((d) => d.referral_id).join(", ")}`);

  const { count, error: countError } = await db.from(TABLE).select("*", { count: "exact", head: true });
  if (countError) throw new Error(`Count failed: ${countError.message}`);

  const tally = (d: string) => decisions.filter((x) => x.decision === d).length;
  console.log(`Evaluated ${decisions.length} referrals from ${csvPath}`);
  console.log(`APPROVE ${tally("APPROVE")} · DENY ${tally("DENY")} · HOLD ${tally("HOLD")}`);
  console.log(`Verified ${stored.size}/${decisions.length} stored, one row each, matching decisions`);
  console.log(`Rows in ${TABLE}: ${count}`);
  const { count: refCount, error: refErr } = await db.from("referrals").select("*", { count: "exact", head: true });
  if (refErr) throw new Error(`Referral count failed: ${refErr.message}`);
  console.log(`Rows in referrals: ${refCount}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
