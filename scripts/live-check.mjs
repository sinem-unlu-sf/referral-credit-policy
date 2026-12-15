// Live checks against the deployed stripe-webhook and database. Run: npm run test:live
// Uses .env.local. Creates temporary referrals and invites (all marked LIVECHECK) and deletes
// everything it wrote at the end. No payments; one read-only Stripe lookup of a charge that
// does not exist in your sandbox.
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

// ---- Invite link → referral → webhook ---------------------------------------------------
const stamp = Date.now();
const rpc = async (fn, args, key = SUPABASE_SECRET_KEY) => {
  const res = await rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }, key);
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
};
const codes = [];
const inviteEventId = `evt_livecheck_inv_${stamp}`;
try {
  const referrer = { referrer_user_id: `U-LIVECHECK-${stamp}`, referrer_workspace_id: `WS-LIVECHECK-R-${stamp}`, referrer_stripe_customer_id: `cus_livecheck_${stamp}` };
  let res = await rpc("create_referral_invite", { p: referrer });
  const code = res.data?.code;
  if (code) codes.push(code);
  check("invite created with a 24-hex code", res.ok && /^[0-9a-f]{24}$/.test(code ?? ""), `${res.status}`);

  const acceptance = { invited_user_id: `U-LIVECHECK-I-${stamp}`, invited_email: "livecheck@example.com", invited_workspace_id: `WS-LIVECHECK-I-${stamp}`, plan: "plus" };
  res = await rpc("accept_referral_invite", { p_code: code, p: acceptance });
  const accepted = res.data;
  check("accepting the invite saves a referral", res.ok && accepted?.created === true && /^REF-[0-9A-F]{10}$/.test(accepted?.referral_id ?? ""), accepted?.referral_id ?? `${res.status}`);

  const stored = (await (await rest(`referrals?referral_id=eq.${accepted?.referral_id}&select=referrer_user_id,invited_workspace_id,plan,invite_code,referrer_stripe_customer_id`)).json())[0];
  check("stored referral carries the referrer's side and the invite code",
    stored?.referrer_user_id === referrer.referrer_user_id && stored?.invite_code === code && stored?.referrer_stripe_customer_id === referrer.referrer_stripe_customer_id && stored?.plan === "plus");
  const meta = accepted?.subscription_metadata ?? {};
  check("subscription metadata = the four values the webhook checks",
    meta.referral_id === accepted?.referral_id && meta.referrer_user_id === referrer.referrer_user_id && meta.invited_workspace_id === acceptance.invited_workspace_id && meta.plan === "plus");

  res = await rpc("accept_referral_invite", { p_code: code, p: acceptance });
  check("accepting again returns the same referral (safe retry)", res.ok && res.data?.created === false && res.data?.referral_id === accepted?.referral_id);

  res = await rpc("accept_referral_invite", { p_code: code, p: { ...acceptance, invited_user_id: referrer.referrer_user_id, invited_workspace_id: `WS-LIVECHECK-S-${stamp}` } });
  check("referrer cannot accept their own invite", !res.ok, res.data?.message);

  const other = await rpc("create_referral_invite", { p: { referrer_user_id: `U-LIVECHECK-O-${stamp}` } });
  if (other.data?.code) codes.push(other.data.code);
  res = await rpc("accept_referral_invite", { p_code: other.data?.code, p: acceptance });
  check("a second invite cannot claim the same workspace", !res.ok, res.data?.message);

  const expired = await rpc("create_referral_invite", { p: { referrer_user_id: `U-LIVECHECK-E-${stamp}`, expires_at: "2026-01-01T00:00:00Z" } });
  if (expired.data?.code) codes.push(expired.data.code);
  res = await rpc("accept_referral_invite", { p_code: expired.data?.code, p: { ...acceptance, invited_workspace_id: `WS-LIVECHECK-X-${stamp}` } });
  check("expired invite is refused", !res.ok, res.data?.message);

  res = await rpc("create_referral_invite", { p: referrer }, SUPABASE_PUBLISHABLE_KEY);
  check("publishable key cannot create invites", !res.ok, `${res.status}`);

  // The webhook, given an invoice carrying this metadata, finds the referral and passes the
  // metadata checks. It then stops at the Stripe charge lookup: the sample's charge ID is not
  // in your sandbox, so it records an error and nothing is written or paid.
  const ev = JSON.parse(readFileSync("test/fixtures/invoice-paid.json", "utf8")).event;
  ev.id = inviteEventId;
  ev.data.object.subscription_details = { metadata: meta };
  const evBody = JSON.stringify(ev);
  const t = Math.floor(Date.now() / 1000);
  const sig = `t=${t},v1=${createHmac("sha256", STRIPE_WEBHOOK_SECRET).update(`${t}.${evBody}`).digest("hex")}`;
  r = await fetch(fnUrl, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": sig }, body: evBody });
  const evRow = (await (await rest(`stripe_webhook_events?event_id=eq.${inviteEventId}&select=status,detail`)).json())[0];
  const credits = await (await rest(`referral_credits?referral_id=eq.${accepted?.referral_id}&select=referral_id`)).json();
  check("webhook finds the invited referral, passes metadata checks, stops at the charge lookup",
    r.status >= 500 && evRow?.status === "error" && /charge/i.test(evRow?.detail ?? "") && credits.length === 0,
    `${r.status} ${evRow?.status}: ${(evRow?.detail ?? "").slice(0, 60)}`);
} finally {
  for (const c of codes) await rest(`referrals?invite_code=eq.${c}`, { method: "DELETE" });
  for (const c of codes) await rest(`referral_invites?code=eq.${c}`, { method: "DELETE" });
  await rest(`stripe_webhook_events?event_id=eq.${inviteEventId}`, { method: "DELETE" });
  const leftInv = await (await rest(`referral_invites?referrer_user_id=like.U-LIVECHECK*&select=code`)).json();
  const leftRef = await (await rest(`referrals?referrer_user_id=like.U-LIVECHECK*&select=referral_id`)).json();
  check("invite test rows cleaned up", leftInv.length === 0 && leftRef.length === 0);
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll live checks passed");
process.exit(failed ? 1 : 0);
