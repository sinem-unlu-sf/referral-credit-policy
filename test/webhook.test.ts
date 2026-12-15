import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyStripePayment,
  handleStripeEvent,
  ineligibility,
  referralMetadata,
  type StripeCharge,
  type StripeEvent,
  type StripeInvoice,
  type WebhookDeps,
} from "../src/webhook.js";
import type { ReferralDecision } from "../src/decision.js";
import type { ReferralRecord } from "../src/types.js";
import { byId } from "./fixtures.js";

const sample = JSON.parse(readFileSync("test/fixtures/invoice-paid.json", "utf8")) as { event: StripeEvent; charge: StripeCharge };
const now = new Date("2026-12-15T00:00:00.000Z");

/** In-memory stand-in for Supabase + Stripe. */
function fakeDeps(referrals: ReferralRecord[], charge: StripeCharge | null = sample.charge) {
  const events = new Map<string, string>();
  const decisions = new Map<string, ReferralDecision>();
  const saved = new Map<string, ReferralRecord>();
  const refs = new Map(referrals.map((r) => [r.referral_id, r]));
  const deps: WebhookDeps = {
    async claimEvent(e) {
      const s = events.get(e.id);
      if (s && s !== "error" && s !== "received") return "done";
      events.set(e.id, "received");
      return "new";
    },
    async finishEvent(id, o) { events.set(id, o.status); },
    async getReferral(id) { return saved.get(id) ?? refs.get(id) ?? null; },
    async getCharge() { return charge; },
    async saveReferral(r) { saved.set(r.referral_id, r); },
    async saveDecision(d) { decisions.set(d.referral_id, d); },
    now: () => now,
  };
  return { deps, events, decisions, saved };
}

/** Build an invoice.paid event for a stored referral, paid by `customer` with `fingerprint`. Hypothetical values. */
function eventFor(r: ReferralRecord, customer: string, fingerprint: string, id = `evt_test_${r.referral_id}`) {
  const e = structuredClone(sample.event);
  e.id = id;
  const inv = e.data.object as StripeInvoice;
  inv.id = `in_test_${r.referral_id}`;
  inv.customer = customer;
  inv.subscription_details = { metadata: { referral_id: r.referral_id, referrer_user_id: r.referrer_user_id, invited_workspace_id: r.invited_workspace_id, plan: r.plan } };
  const charge = structuredClone(sample.charge);
  charge.payment_method_details = { card: { fingerprint } };
  return { event: e, charge };
}

// ---- Fixture: the sample payload --------------------------------------------------

test("sample payload is an eligible first invoice for REF-01287", () => {
  assert.equal(ineligibility(sample.event), null);
  assert.equal(referralMetadata(sample.event.data.object as StripeInvoice).referral_id, "REF-01287");
});

test("sample payload: REF-01287 is not in the referrals table → referral_not_found, no decision", async () => {
  const f = fakeDeps([byId("REF-00001")]);
  const r = await handleStripeEvent(sample.event, f.deps);
  assert.equal(r.status, "referral_not_found");
  assert.equal(f.decisions.size, 0);
  assert.equal(f.events.get(sample.event.id), "referral_not_found");
});

test("Stripe values replace the stored payment fields", () => {
  const rec = applyStripePayment(byId("REF-00001"), sample.event.data.object as StripeInvoice, sample.charge);
  assert.equal(rec.stripe_invoice_id, "in_1QjX7mLkN4p2Rt7sQa3ZbE6f");
  assert.equal(rec.first_invoice_paid_at, "2026-11-14");
  assert.equal(rec.first_payment_amount, "36.00");
  assert.equal(rec.invited_stripe_customer_id, "cus_R8mTq2VxKp5LzN");
  assert.equal(rec.invited_card_fingerprint, "Hq7vN2xLp4TbW9sK");
  assert.equal(rec.seat_count, "3");
  assert.equal(rec.plan, "plus");
});

test("API 2025+ shape: metadata under parent.subscription_details is read", () => {
  const inv = structuredClone(sample.event.data.object) as StripeInvoice;
  const meta = inv.subscription_details!.metadata!;
  delete inv.subscription_details;
  inv.parent = { subscription_details: { metadata: meta } };
  assert.equal(referralMetadata(inv).referral_id, "REF-01287");
});

// ---- Eligibility --------------------------------------------------------------------

for (const [name, change, expect] of [
  ["other event type", (e: StripeEvent) => { e.type = "invoice.created"; }, /not invoice.paid/],
  ["renewal invoice", (e: StripeEvent) => { (e.data.object as StripeInvoice).billing_reason = "subscription_cycle"; }, /not a first invoice/],
  ["zero amount", (e: StripeEvent) => { (e.data.object as StripeInvoice).amount_paid = 0; }, /no paying customer/],
  ["no referral metadata", (e: StripeEvent) => { (e.data.object as StripeInvoice).subscription_details = { metadata: {} }; }, /no referral_id/],
] as const) {
  test(`ignored: ${name}`, async () => {
    const e = structuredClone(sample.event);
    change(e);
    assert.match(ineligibility(e)!, expect);
    const f = fakeDeps([]);
    assert.equal((await handleStripeEvent(e, f.deps)).status, "ignored");
    assert.equal(f.decisions.size, 0);
  });
}

// ---- Decisions through the webhook --------------------------------------------------

test("new payer with own card and customer → APPROVE / NO_MATCH", async () => {
  const ref = byId("REF-00001");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150001Tq", "Pm42ZsNe150001Cr");
  const f = fakeDeps([ref], charge);
  const r = await handleStripeEvent(event, f.deps);
  assert.equal(r.status, "processed");
  assert.equal(r.decision?.decision, "APPROVE");
  assert.equal(f.decisions.get("REF-00001")?.reason_code, "NO_MATCH");
});

test("paid with the referrer's card → DENY / CARD_FINGERPRINT_MATCH", async () => {
  const ref = byId("REF-00004");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150004Tq", ref.referrer_card_fingerprint);
  const r = await handleStripeEvent(event, fakeDeps([ref], charge).deps);
  assert.equal(r.decision?.reason_code, "CARD_FINGERPRINT_MATCH");
});

test("billed to the referrer's Stripe customer → confirmed by Stripe → DENY / STRIPE_CUSTOMER_MATCH", async () => {
  const ref = byId("REF-00008");
  const { event, charge } = eventFor(ref, ref.referrer_stripe_customer_id, "Pm42ZsNe150008Cr");
  const r = await handleStripeEvent(event, fakeDeps([ref], charge).deps);
  assert.equal(r.decision?.reason_code, "STRIPE_CUSTOMER_MATCH");
  assert.equal(r.decision?.decision, "DENY");
});

test("stored device overlap still holds after payment → HOLD / DEVICE_MATCH", async () => {
  const ref = byId("REF-00016");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150016Tq", "Pm42ZsNe150016Cr");
  const r = await handleStripeEvent(event, fakeDeps([ref], charge).deps);
  assert.equal(r.decision?.reason_code, "DEVICE_MATCH");
  assert.equal(r.decision?.decision, "HOLD");
});

test("refunded or disputed charge gives no card evidence", async () => {
  const ref = byId("REF-00004");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150004Tq", ref.referrer_card_fingerprint);
  charge.refunded = true;
  const r = await handleStripeEvent(event, fakeDeps([ref], charge).deps);
  assert.equal(r.decision?.reason_code, "NO_MATCH");
});

test("no charge found → card left empty, never a match", async () => {
  const ref = byId("REF-00004");
  const { event } = eventFor(ref, "cus_Hb3Wn8150004Tq", ref.referrer_card_fingerprint);
  const r = await handleStripeEvent(event, fakeDeps([ref], null).deps);
  assert.equal(r.decision?.reason_code, "NO_MATCH");
});

// ---- Safety ---------------------------------------------------------------------------

test("metadata that disagrees with the stored referral → metadata_mismatch, no decision", async () => {
  const ref = byId("REF-00001");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150001Tq", "Pm42ZsNe150001Cr");
  (event.data.object as StripeInvoice).subscription_details!.metadata!.referrer_user_id = "U-999999";
  const f = fakeDeps([ref], charge);
  const r = await handleStripeEvent(event, f.deps);
  assert.equal(r.status, "metadata_mismatch");
  assert.equal(f.decisions.size, 0);
});

test("redelivered event is a no-op", async () => {
  const ref = byId("REF-00001");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150001Tq", "Pm42ZsNe150001Cr");
  const f = fakeDeps([ref], charge);
  assert.equal((await handleStripeEvent(event, f.deps)).status, "processed");
  assert.equal((await handleStripeEvent(event, f.deps)).status, "duplicate");
});

test("an event that failed can be retried", async () => {
  const ref = byId("REF-00001");
  const { event, charge } = eventFor(ref, "cus_Hb3Wn8150001Tq", "Pm42ZsNe150001Cr");
  const f = fakeDeps([ref], charge);
  const save = f.deps.saveDecision;
  f.deps.saveDecision = async () => { throw new Error("db down"); };
  await assert.rejects(handleStripeEvent(event, f.deps), /db down/);
  f.events.set(event.id, "error"); // what the Edge Function records on failure
  f.deps.saveDecision = save;
  assert.equal((await handleStripeEvent(event, f.deps)).status, "processed");
});

// ---- Bundle is up to date --------------------------------------------------------------

test("supabase/functions/_shared/policy.js matches a fresh build of src/webhook.ts", async () => {
  const { buildSync } = await import("esbuild");
  const fresh = buildSync({
    entryPoints: ["src/webhook.ts"], bundle: true, format: "esm", platform: "neutral", write: false,
    banner: { js: "// GENERATED by npm run build:function from src/webhook.ts. Do not edit." },
  }).outputFiles[0]!.text;
  assert.equal(readFileSync("supabase/functions/_shared/policy.js", "utf8"), fresh, "run npm run build:function");
});
