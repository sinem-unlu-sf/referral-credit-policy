// Live checks against the deployed stripe-webhook and database. Run: npm run test:live
// Uses .env.local. Creates one temporary referral (REF-LIVECHECK-*) and deletes everything
// it wrote at the end. Makes no Stripe API calls and no payments.
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET } = process.env;
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET }))
  if (!v) throw new Error(`${k} missing: run with --env-file=.env.local`);

const fnUrl = `${SUPABASE_URL}/functions/v1/stripe-webhook`;
const rest = (path, init = {}, key = SUPABASE_SECRET_KEY) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation", ...init.headers } });
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  (${extra})` : ""}`); if (!ok) failed++; };

// ---- Webhook endpoint -------------------------------------------------------------------
const sample = JSON.parse(readFileSync("test/fixtures/invoice-paid.json", "utf8")).event;
sample.id = `evt_livecheck_${Date.now()}`;
const body = JSON.stringify(sample);
const sign = (secret) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`; };
const post = (headers) => fetch(fnUrl, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body });

let r = await post({});
check("unsigned request rejected", r.status === 400, `${r.status}`);
r = await post({ "Stripe-Signature": sign("whsec_wrong") });
check("wrong signature rejected", r.status === 400, `${r.status}`);
r = await post({ "Stripe-Signature": sign(STRIPE_WEBHOOK_SECRET) });
let j = await r.json();
check("signed event for unknown referral → referral_not_found", r.status === 200 && j.status === "referral_not_found", `${r.status} ${j.status}`);
r = await post({ "Stripe-Signature": sign(STRIPE_WEBHOOK_SECRET) });
j = await r.json();
check("same event again → duplicate", r.status === 200 && j.status === "duplicate", `${r.status} ${j.status}`);

// ---- Database: concurrent awards for one referral ---------------------------------------
const id = `REF-LIVECHECK-${Date.now()}`;
const referral = { referral_id: id, referrer_user_id: "U-LIVECHECK", invited_user_id: `U-${id}`, invited_workspace_id: `WS-${id}`, plan: "plus" };
try {
  r = await rest("referrals", { method: "POST", body: JSON.stringify(referral) });
  check("temporary referral created", r.ok, `${r.status}`);

  const commit = (n) => ({
    event_id: `evt_${id}_${n}`, referral_id: id,
    referral: { stripe_invoice_id: `in_${id}`, first_invoice_paid_at: "2026-12-16", first_payment_amount: "12.00",
      invited_stripe_customer_id: `cus_${id}`, invited_billing_email: "", invited_card_fingerprint: "", seat_count: "1", plan: "plus" },
    payment: { stripe_invoice_id: `in_${id}`, first_invoice_paid_at: "2026-12-16T00:00:00Z", first_payment_amount_cents: 1200, currency: "usd",
      seat_count: 1, plan: "plus", invited_stripe_customer_id: `cus_${id}`, invited_billing_email: "", invited_card_fingerprint: "",
      payment_status: "succeeded", livemode: false },
    decision: { referral_id: id, decision: "APPROVE", reason_code: "NO_MATCH", matched_signals: [], explanation: "live check", evaluated_at: new Date().toISOString() },
    credit: { amount_cents: 1000, currency: "usd" },
  });
  const outcomes = await Promise.all([1, 2, 3, 4, 5].map(async (n) => {
    const res = await rest("rpc/record_first_invoice", { method: "POST", body: JSON.stringify({ p: commit(n) }) });
    return res.ok ? (await res.json()).outcome : `HTTP ${res.status}`;
  }));
  const credited = outcomes.filter((o) => o === "credited").length;
  check("5 simultaneous awards → exactly 1 credited", credited === 1 && outcomes.every((o) => o === "credited" || o === "already_credited"), outcomes.join(","));

  r = await rest(`referral_credits?referral_id=eq.${id}&select=amount_cents,currency`);
  const rows = await r.json();
  check("one credit row, 1000 usd", rows.length === 1 && rows[0].amount_cents === 1000 && rows[0].currency === "usd", JSON.stringify(rows));

  r = await rest("rpc/record_first_invoice", { method: "POST", body: JSON.stringify({ p: commit(9) }) }, SUPABASE_PUBLISHABLE_KEY);
  check("publishable key cannot call record_first_invoice", !r.ok, `${r.status}`);
  r = await rest("referral_credits?select=referral_id&limit=1", {}, SUPABASE_PUBLISHABLE_KEY);
  check("publishable key cannot read referral_credits", !r.ok, `${r.status}`);
} finally {
  for (const t of ["referral_credits", "referral_first_payments", "referral_credit_decisions", "referrals"])
    await rest(`${t}?referral_id=eq.${id}`, { method: "DELETE" });
  await rest(`stripe_webhook_events?event_id=like.evt_livecheck_*`, { method: "DELETE" });
  const left = await (await rest(`referrals?referral_id=eq.${id}&select=referral_id`)).json();
  check("temporary rows cleaned up", left.length === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll live checks passed");
process.exit(failed ? 1 : 0);
