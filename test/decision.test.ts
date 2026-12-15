import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { decide, decideAll, DECISION_FOR_REASON, REASON_CODES } from "../src/decision.js";
import { byId, records } from "./fixtures.js";

const now = new Date("2026-12-09T00:00:00.000Z");
const base = byId("REF-00001"); // no signals at all
// Hypothetical Stripe lookups for testing; not confirmed facts.
const confirmed = (r: typeof base) => ({ invoiceCustomers: { [r.stripe_invoice_id]: r.referrer_stripe_customer_id } });
const refuted = (r: typeof base) => ({ invoiceCustomers: { [r.stripe_invoice_id]: "cus_Hb3Wn8150001Tq" } });

// ---- Output shape -------------------------------------------------------------

test("result has exactly the required fields", () => {
  const d = decide(base, { now });
  assert.deepEqual(Object.keys(d).sort(),
    ["decision", "evaluated_at", "explanation", "matched_signals", "reason_code", "referral_id"]);
  assert.equal(d.evaluated_at, "2026-12-09T00:00:00.000Z");
});

// ---- Individual signals -------------------------------------------------------

const single: Array<[string, Partial<typeof base>, string, string]> = [
  ["card fingerprint", { invited_card_fingerprint: base.referrer_card_fingerprint }, "CARD_FINGERPRINT_MATCH", "DENY"],
  ["Stripe customer (unverified)", { invited_stripe_customer_id: base.referrer_stripe_customer_id }, "STRIPE_CUSTOMER_UNVERIFIED", "HOLD"],
  ["billing email", { invited_billing_email: base.referrer_email }, "BILLING_EMAIL_IS_REFERRER", "HOLD"],
  ["device", { invited_device_id: base.referrer_device_id }, "DEVICE_MATCH", "HOLD"],
  ["signup IP (informational)", { invited_signup_ip: base.referrer_signup_ip }, "NO_MATCH", "APPROVE"],
  ["surname (informational)", { invited_email: "someone.wright150001@gmail.com" }, "NO_MATCH", "APPROVE"],
  ["company domain (informational)", { invited_email: "x.y150001@oakmontdesign.com", invited_email_domain: "oakmontdesign.com" }, "NO_MATCH", "APPROVE"],
];
for (const [name, change, code, decision] of single) {
  test(`single signal: ${name} → ${code} / ${decision}`, () => {
    const d = decide({ ...base, ...change }, { now });
    assert.equal(d.reason_code, code);
    assert.equal(d.decision, decision);
    assert.equal(d.matched_signals.length, 1, "the one signal is stored");
  });
}

test("email alias (informational) → NO_MATCH, stored together with the surname it implies", () => {
  const d = decide({ ...base, invited_email: "emma.wright.alt150001@gmail.com" }, { now });
  assert.equal(d.reason_code, "NO_MATCH");
  assert.deepEqual(d.matched_signals.map((s) => s.signal).sort(), ["email-alias-pattern", "shared-last-name"]);
});

test("Stripe customer confirmed in Stripe → STRIPE_CUSTOMER_MATCH / DENY", () => {
  const r = { ...base, invited_stripe_customer_id: base.referrer_stripe_customer_id };
  const d = decide(r, { now, verification: confirmed(r) });
  assert.equal(d.reason_code, "STRIPE_CUSTOMER_MATCH");
  assert.equal(d.decision, "DENY");
});

test("Stripe customer refuted by Stripe → ignored, data issue noted, APPROVE", () => {
  const r = { ...base, invited_stripe_customer_id: base.referrer_stripe_customer_id };
  const d = decide(r, { now, verification: refuted(r) });
  assert.equal(d.reason_code, "NO_MATCH");
  assert.match(d.explanation, /Data issue/);
  assert.equal(d.matched_signals[0]?.verification, "refuted");
});

// ---- Priority and overlapping signals ----------------------------------------

test("priority order is exactly as specified", () => {
  assert.deepEqual([...REASON_CODES], [
    "CARD_FINGERPRINT_MATCH", "STRIPE_CUSTOMER_MATCH", "STRIPE_CUSTOMER_UNVERIFIED",
    "BILLING_EMAIL_IS_REFERRER", "DEVICE_MATCH", "NO_QUALIFYING_PAYMENT", "UNKNOWN_PLAN", "NO_MATCH",
  ]);
});

test("each adjacent pair: the higher code wins when both match", () => {
  const all = {
    invited_card_fingerprint: base.referrer_card_fingerprint,
    invited_stripe_customer_id: base.referrer_stripe_customer_id,
    invited_billing_email: base.referrer_email,
    invited_device_id: base.referrer_device_id,
    invited_signup_ip: base.referrer_signup_ip,
  };
  const r = { ...base, ...all };
  assert.equal(decide(r, { now, verification: confirmed(r) }).reason_code, "CARD_FINGERPRINT_MATCH");
  const noCard = { ...r, invited_card_fingerprint: "Pm42ZsNe150001Cr" };
  assert.equal(decide(noCard, { now, verification: confirmed(noCard) }).reason_code, "STRIPE_CUSTOMER_MATCH");
  assert.equal(decide(noCard, { now }).reason_code, "STRIPE_CUSTOMER_UNVERIFIED");
  const noStripe = { ...noCard, invited_stripe_customer_id: "cus_Hb3Wn8150001Tq" };
  assert.equal(decide(noStripe, { now }).reason_code, "BILLING_EMAIL_IS_REFERRER");
  const noBilling = { ...noStripe, invited_billing_email: base.invited_billing_email };
  assert.equal(decide(noBilling, { now }).reason_code, "DEVICE_MATCH");
  const noDevice = { ...noBilling, invited_device_id: base.invited_device_id };
  assert.equal(decide(noDevice, { now }).reason_code, "NO_MATCH"); // IP alone is informational
});

test("REF-00020: card wins over six other matched signals, all of which are stored", () => {
  const d = decide(byId("REF-00020"), { now });
  assert.equal(d.reason_code, "CARD_FINGERPRINT_MATCH");
  assert.equal(d.decision, "DENY");
  assert.deepEqual(d.matched_signals.map((s) => s.signal).sort(), [
    "billing-email-is-referrer", "card-fingerprint-match", "device-match",
    "email-alias-pattern", "shared-last-name", "signup-ip-match", "stripe-customer-match",
  ]);
  assert.deepEqual(d.matched_signals.filter((s) => s.decisive).map((s) => s.signal), ["card-fingerprint-match"]);
  assert.match(d.explanation, /Also matched: STRIPE_CUSTOMER_UNVERIFIED, BILLING_EMAIL_IS_REFERRER, DEVICE_MATCH/);
});

test("REF-00016: device is the only decisive signal → DEVICE_MATCH / HOLD", () => {
  const d = decide(byId("REF-00016"), { now });
  assert.equal(d.reason_code, "DEVICE_MATCH");
  assert.equal(d.decision, "HOLD");
});

test("informational signals are stored but never decisive", () => {
  const d = decide(byId("REF-00004"), { now }); // card + shared surname
  const surname = d.matched_signals.find((s) => s.signal === "shared-last-name");
  assert.ok(surname);
  assert.equal(surname.decisive, false);
  assert.equal(surname.strength, "informational");
});

// ---- Missing values -----------------------------------------------------------

test("empty values on both sides are never a match", () => {
  const blank = {
    ...base,
    referrer_card_fingerprint: "", invited_card_fingerprint: "",
    referrer_stripe_customer_id: "", invited_stripe_customer_id: "",
    referrer_device_id: "", invited_device_id: "",
    referrer_signup_ip: "", invited_signup_ip: "",
    invited_billing_email: "",
  };
  const d = decide(blank, { now });
  assert.equal(d.matched_signals.length, 0);
  assert.equal(d.reason_code, "NO_MATCH");
});

test("no paid first invoice → NO_QUALIFYING_PAYMENT / HOLD", () => {
  for (const change of [{ stripe_invoice_id: "" }, { first_invoice_paid_at: "" }, { stripe_invoice_id: " " }]) {
    const d = decide({ ...base, ...change }, { now });
    assert.equal(d.reason_code, "NO_QUALIFYING_PAYMENT");
    assert.equal(d.decision, "HOLD");
  }
});

test("self-referral evidence outranks a missing payment", () => {
  const r = { ...base, first_invoice_paid_at: "", invited_card_fingerprint: base.referrer_card_fingerprint };
  const d = decide(r, { now });
  assert.equal(d.reason_code, "CARD_FINGERPRINT_MATCH");
  assert.match(d.explanation, /Also matched: NO_QUALIFYING_PAYMENT/);
});

// ---- Whole export --------------------------------------------------------------

test("export: all three outcomes, counts 31 / 3 / 6, one decision per referral", () => {
  const ds = decideAll(records, { now });
  const count = (x: string) => ds.filter((d) => d.decision === x).length;
  assert.equal(ds.length, 40);
  assert.equal(new Set(ds.map((d) => d.referral_id)).size, 40);
  assert.deepEqual([count("APPROVE"), count("DENY"), count("HOLD")], [31, 3, 6]);
  for (const d of ds) assert.equal(d.decision, DECISION_FOR_REASON[d.reason_code]);
});

test("export: reason codes per referral", () => {
  const got = Object.fromEntries(decideAll(records, { now }).filter((d) => d.reason_code !== "NO_MATCH").map((d) => [d.referral_id, d.reason_code]));
  assert.deepEqual(got, {
    "REF-00004": "CARD_FINGERPRINT_MATCH",
    "REF-00008": "STRIPE_CUSTOMER_UNVERIFIED",
    "REF-00012": "BILLING_EMAIL_IS_REFERRER",
    "REF-00016": "DEVICE_MATCH",
    "REF-00020": "CARD_FINGERPRINT_MATCH",
    "REF-00024": "CARD_FINGERPRINT_MATCH",
    "REF-00028": "STRIPE_CUSTOMER_UNVERIFIED",
    "REF-00032": "BILLING_EMAIL_IS_REFERRER",
    "REF-00036": "DEVICE_MATCH",
  });
});

test("decideAll rejects duplicate or missing referral IDs", () => {
  assert.throws(() => decideAll([base, base]), /Duplicate/);
  assert.throws(() => decideAll([{ ...base, referral_id: "" }]), /without referral_id/);
});

// ---- Migration matches the code ------------------------------------------------

test("migration allows exactly the reason codes and decisions the code produces", () => {
  const dir = "supabase/migrations";
  const sql = readdirSync(dir).sort().map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
  for (const code of REASON_CODES) assert.ok(sql.includes(`'${code}'`), code);
  for (const d of ["APPROVE", "DENY", "HOLD"]) assert.ok(sql.includes(`'${d}'`), d);
  assert.match(sql, /referral_id\s+text primary key/);
  assert.match(sql, /enable row level security/);
});
