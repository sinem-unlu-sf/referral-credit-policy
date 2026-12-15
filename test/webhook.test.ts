import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EventBusyError,
  handleStripeEvent,
  ineligibility,
  PaymentDetailsMissingError,
  referralMetadata,
  type CommitOutcome,
  type FirstInvoiceCommit,
  type StripeCharge,
  type StripeEvent,
  type StripeInvoice,
  type WebhookDeps,
} from "../src/webhook.js";
import { REFERRAL_CREDIT } from "../src/credit.js";
import { signPayload, verifyStripeSignature } from "../src/stripeSignature.js";
import type { ReferralRecord } from "../src/types.js";
import { byId } from "./fixtures.js";

const sample = JSON.parse(readFileSync("test/fixtures/invoice-paid.json", "utf8")) as { event: StripeEvent; charge: StripeCharge };
const now = new Date("2026-12-16T00:00:00.000Z");
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * In-memory stand-in for Supabase + Stripe. recordFirstInvoice mirrors the SQL function
 * record_first_invoice: it runs without awaiting (atomic, like the locked transaction) and
 * enforces the same unique constraints. Lookups yield, so concurrent handlers interleave.
 */
function fakeWorld(referrals: ReferralRecord[], charge: StripeCharge | null, expectLivemode = false) {
  const events = new Map<string, { status: string; at: number }>();
  const refs = new Map(referrals.map((r) => [r.referral_id, { ...r }]));
  const firstPayments = new Map<string, string>(); // referral_id -> invoice
  const credits = new Map<string, FirstInvoiceCommit>(); // referral_id -> commit
  const creditKeys = new Set<string>(); // invited user / event / invoice uniqueness
  const decisions = new Map<string, string>();
  const deps: WebhookDeps = {
    expectLivemode,
    async claimEvent(e) {
      const row = events.get(e.id);
      if (!row) { events.set(e.id, { status: "received", at: Date.now() }); return "new"; }
      if (row.status === "received" && Date.now() - row.at < 120_000) return "busy";
      if (row.status !== "received" && row.status !== "error") return "done";
      events.set(e.id, { status: "received", at: Date.now() });
      return "new";
    },
    async finishEvent(id, status) { events.set(id, { status, at: Date.now() }); },
    async getReferral(id) { await tick(); const r = refs.get(id); return r ? { ...r } : null; },
    async getCharge() { await tick(); return charge ? structuredClone(charge) : null; },
    async recordFirstInvoice(c) {
      const ref = refs.get(c.referral_id);
      if (!ref) throw new Error("referral not found");
      let outcome: CommitOutcome;
      let awarded = false;
      const paidInvoice = firstPayments.get(c.referral_id);
      if (paidInvoice && paidInvoice !== c.payment.stripe_invoice_id) outcome = "referral_already_paid";
      else if (ref.credit_status === "credited" || credits.has(c.referral_id)) outcome = "already_credited";
      else {
        if (!paidInvoice) firstPayments.set(c.referral_id, c.payment.stripe_invoice_id);
        decisions.set(c.referral_id, c.decision.decision);
        if (c.decision.decision === "APPROVE" && c.credit) {
          const keys = [`u:${ref.invited_user_id}`, `e:${c.event_id}`, `i:${c.payment.stripe_invoice_id}`];
          if (!keys.some((k) => creditKeys.has(k))) {
            keys.forEach((k) => creditKeys.add(k));
            credits.set(c.referral_id, c);
            ref.credit_status = "credited";
            awarded = true;
          }
          outcome = awarded ? "credited" : "already_credited";
        } else outcome = "decided";
      }
      events.set(c.event_id, { status: outcome, at: Date.now() });
      return { outcome, credit_awarded: awarded };
    },
    now: () => now,
  };
  return { deps, events, credits, decisions, firstPayments };
}

/** A referral from the export with its old credit cleared: test data for a not-yet-credited referral. */
function uncredited(id: string): ReferralRecord {
  return { ...byId(id), credit_status: "", credit_amount: "", credited_at: "" };
}

/** A first-invoice event for `r`, paid by `customer` with a card `fingerprint`. Hypothetical IDs and values. */
function eventFor(r: ReferralRecord, opts: { customer?: string; fingerprint?: string; eventId?: string; invoiceId?: string } = {}) {
  const e = structuredClone(sample.event);
  e.id = opts.eventId ?? `evt_test_${r.referral_id}`;
  const inv = e.data.object as StripeInvoice;
  inv.id = opts.invoiceId ?? `in_test_${r.referral_id}`;
  inv.customer = opts.customer ?? `cus_test_${r.referral_id}`;
  inv.subscription_details = { metadata: { referral_id: r.referral_id, referrer_user_id: r.referrer_user_id, invited_workspace_id: r.invited_workspace_id, plan: r.plan } };
  const charge = structuredClone(sample.charge);
  charge.amount = inv.amount_paid;
  charge.amount_refunded = 0;
  charge.payment_method_details = { card: { fingerprint: opts.fingerprint ?? `fp_test_${r.referral_id}` } };
  return { event: e, inv, charge };
}

const ref1 = uncredited("REF-00001"); // plus, no self-referral signals

// ---- 1. Valid first subscription payment ----------------------------------------------------

test("1. valid first subscription payment → credited, amount from REFERRAL_CREDIT", async () => {
  const { event, charge } = eventFor(ref1);
  const w = fakeWorld([ref1], charge);
  const r = await handleStripeEvent(event, w.deps);
  assert.equal(r.status, "credited");
  assert.equal(r.creditAwarded, true);
  assert.equal(r.decision?.decision, "APPROVE");
  const c = w.credits.get("REF-00001")!;
  assert.deepEqual(c.credit, { amount_cents: REFERRAL_CREDIT.amountCents.plus, currency: "usd" });
  assert.equal(c.payment.first_payment_amount_cents, 3600);
  assert.equal(c.payment.first_invoice_paid_at, "2026-11-14T17:41:57.000Z");
  assert.equal(c.payment.seat_count, 3);
});

test("Business plan pays the Business amount", async () => {
  const ref = uncredited("REF-00002"); // business, clean
  const { event, charge } = eventFor(ref);
  const w = fakeWorld([ref], charge);
  await handleStripeEvent(event, w.deps);
  assert.equal(w.credits.get("REF-00002")?.credit?.amount_cents, REFERRAL_CREDIT.amountCents.business);
});

// ---- 2 & 3. Duplicates ----------------------------------------------------------------------

test("2. duplicate event ID → duplicate, still one credit", async () => {
  const { event, charge } = eventFor(ref1);
  const w = fakeWorld([ref1], charge);
  await handleStripeEvent(event, w.deps);
  assert.equal((await handleStripeEvent(event, w.deps)).status, "duplicate");
  assert.equal(w.credits.size, 1);
});

test("3. same referral, same invoice, different event ID → already_credited", async () => {
  const a = eventFor(ref1, { eventId: "evt_test_a" });
  const b = eventFor(ref1, { eventId: "evt_test_b" });
  const w = fakeWorld([ref1], a.charge);
  await handleStripeEvent(a.event, w.deps);
  assert.equal((await handleStripeEvent(b.event, w.deps)).status, "already_credited");
  assert.equal(w.credits.size, 1);
});

test("3b. same referral, a second first-invoice → referral_already_paid", async () => {
  const a = eventFor(ref1, { eventId: "evt_test_a", invoiceId: "in_test_a" });
  const b = eventFor(ref1, { eventId: "evt_test_b", invoiceId: "in_test_b" });
  const w = fakeWorld([ref1], a.charge);
  await handleStripeEvent(a.event, w.deps);
  assert.equal((await handleStripeEvent(b.event, w.deps)).status, "referral_already_paid");
  assert.equal(w.credits.size, 1);
});

test("referral already credited before the webhook (all 40 export rows) → already_credited", async () => {
  const ref = byId("REF-00001"); // credit_status = credited in the export
  const { event, charge } = eventFor(ref);
  const w = fakeWorld([ref], charge);
  assert.equal((await handleStripeEvent(event, w.deps)).status, "already_credited");
  assert.equal(w.credits.size, 0);
});

// ---- 4, 5, 7, 8. Ignored events -------------------------------------------------------------

const ignoredCases: Array<[string, (e: StripeEvent) => void, RegExp, boolean?]> = [
  ["4. renewal (subscription_cycle)", (e) => { (e.data.object as StripeInvoice).billing_reason = "subscription_cycle"; }, /not a first invoice/],
  ["5. unpaid invoice (status open)", (e) => { (e.data.object as StripeInvoice).status = "open"; }, /not paid/],
  ["5b. amount still due", (e) => { (e.data.object as StripeInvoice).amount_remaining = 1200; }, /still due/],
  ["5c. zero amount paid", (e) => { (e.data.object as StripeInvoice).amount_paid = 0; }, /no paying customer/],
  ["7. test event in production", () => {}, /livemode false does not match/, true],
  ["7b. live event in the sandbox", (e) => { e.livemode = true; }, /livemode true does not match/],
  ["8. missing referral metadata", (e) => { (e.data.object as StripeInvoice).subscription_details = { metadata: {} }; }, /no referral_id/],
  ["other event type", (e) => { e.type = "invoice.payment_failed"; }, /not invoice.paid/],
];
for (const [name, change, why, production] of ignoredCases) {
  test(`${name} → ignored, no credit`, async () => {
    const { event, charge } = eventFor(ref1);
    change(event);
    const w = fakeWorld([ref1], charge, production ?? false);
    const r = await handleStripeEvent(event, w.deps);
    assert.equal(r.status, "ignored");
    assert.match(r.detail!, why);
    assert.equal(w.credits.size, 0);
  });
}

// ---- 6. Signatures --------------------------------------------------------------------------

const secret = "whsec_test_only_not_a_real_secret";
const payload = JSON.stringify(sample.event);
const t = Math.floor(now.getTime() / 1000);

test("6. valid signature is accepted", async () => {
  const header = `t=${t},v1=${await signPayload(payload, secret, t)}`;
  await verifyStripeSignature(payload, header, secret, { nowSeconds: t });
});

for (const [name, header, expect] of [
  ["missing header", null, /missing/],
  ["wrong secret", async () => `t=${t},v1=${await signPayload(payload, "whsec_other", t)}`, /invalid signature/],
  ["tampered payload", async () => `t=${t},v1=${await signPayload(payload + " ", secret, t)}`, /invalid signature/],
  ["old timestamp (replay)", async () => `t=${t - 600},v1=${await signPayload(payload, secret, t - 600)}`, /tolerance/],
  ["malformed header", async () => "garbage", /malformed/],
] as const) {
  test(`6. invalid signature rejected: ${name}`, async () => {
    const h = typeof header === "function" ? await header() : header;
    await assert.rejects(verifyStripeSignature(payload, h, secret, { nowSeconds: t }), expect);
  });
}

// ---- 9, 10, 11. Referral lookup and metadata ------------------------------------------------

test("9. nonexistent referral → referral_not_found, no credit", async () => {
  const w = fakeWorld([ref1], sample.charge);
  const r = await handleStripeEvent(sample.event, w.deps); // REF-01287 is not stored
  assert.equal(r.status, "referral_not_found");
  assert.equal(w.credits.size, 0);
});

for (const [name, field] of [["10. mismatched referrer ID", "referrer_user_id"], ["11. mismatched invited workspace ID", "invited_workspace_id"]] as const) {
  test(`${name} → metadata_mismatch, no credit`, async () => {
    const { event, inv, charge } = eventFor(ref1);
    inv.subscription_details!.metadata![field] = "FORGED-1";
    const w = fakeWorld([ref1], charge);
    const r = await handleStripeEvent(event, w.deps);
    assert.equal(r.status, "metadata_mismatch");
    assert.equal(w.credits.size, 0);
  });
}

test("metadata missing referrer_user_id → metadata_mismatch (stored referral is authoritative)", async () => {
  const { event, inv, charge } = eventFor(ref1);
  delete inv.subscription_details!.metadata!.referrer_user_id;
  assert.equal((await handleStripeEvent(event, fakeWorld([ref1], charge).deps)).status, "metadata_mismatch");
});

test("metadata plan disagreeing with stored plan → metadata_mismatch", async () => {
  const { event, inv, charge } = eventFor(ref1);
  inv.subscription_details!.metadata!.plan = "business";
  assert.equal((await handleStripeEvent(event, fakeWorld([ref1], charge).deps)).status, "metadata_mismatch");
});

// ---- 12, 13, 15. Payment problems -----------------------------------------------------------

for (const [name, change, status] of [
  ["12. refunded payment", (c: StripeCharge) => { c.refunded = true; c.amount_refunded = 3600; }, "payment_not_settled"],
  ["12b. partially refunded payment", (c: StripeCharge) => { c.amount_refunded = 1200; }, "payment_not_settled"],
  ["13. disputed payment", (c: StripeCharge) => { c.disputed = true; }, "payment_not_settled"],
  ["failed charge", (c: StripeCharge) => { c.status = "failed"; }, "payment_not_settled"],
  ["15. charge amount ≠ invoice amount", (c: StripeCharge) => { c.amount = 1200; }, "payment_mismatch"],
] as const) {
  test(`${name} → ${status}, no credit`, async () => {
    const { event, charge } = eventFor(ref1);
    change(charge);
    const w = fakeWorld([ref1], charge);
    const r = await handleStripeEvent(event, w.deps);
    assert.equal(r.status, status);
    assert.equal(w.credits.size, 0);
  });
}

test("15b. payment details missing (no charge) → throws, nothing written, Stripe retries", async () => {
  const { event } = eventFor(ref1);
  const w = fakeWorld([ref1], null);
  await assert.rejects(handleStripeEvent(event, w.deps), PaymentDetailsMissingError);
  assert.equal(w.credits.size, 0);
  assert.equal(w.firstPayments.size, 0);
});

for (const [name, change] of [
  ["no data.object", (e: StripeEvent) => { (e as { data: unknown }).data = {}; }],
  ["no paid_at", (e: StripeEvent) => { (e.data.object as StripeInvoice).status_transitions = {}; }],
  ["no customer", (e: StripeEvent) => { (e.data.object as StripeInvoice).customer = null; }],
  ["non-integer amount", (e: StripeEvent) => { (e.data.object as StripeInvoice).amount_paid = 36.5; }],
  ["total ≠ amount_paid", (e: StripeEvent) => { (e.data.object as StripeInvoice).total = 4800; }],
] as const) {
  test(`15c. malformed payload (${name}) → ignored, no credit`, async () => {
    const { event, charge } = eventFor(ref1);
    change(event);
    const w = fakeWorld([ref1], charge);
    assert.equal((await handleStripeEvent(event, w.deps)).status, "ignored");
    assert.equal(w.credits.size, 0);
  });
}

// ---- 14. Concurrency ------------------------------------------------------------------------

test("14. two simultaneous deliveries of the same event → one credit, the other is retried later", async () => {
  const { event, charge } = eventFor(ref1);
  const w = fakeWorld([ref1], charge);
  const results = await Promise.allSettled([handleStripeEvent(event, w.deps), handleStripeEvent(event, w.deps)]);
  assert.equal(results.filter((r) => r.status === "fulfilled" && r.value.status === "credited").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && r.reason instanceof EventBusyError).length, 1);
  assert.equal(w.credits.size, 1);
});

test("14b. two simultaneous events for the same referral → exactly one credit", async () => {
  const a = eventFor(ref1, { eventId: "evt_test_a" });
  const b = eventFor(ref1, { eventId: "evt_test_b" });
  const w = fakeWorld([ref1], a.charge);
  const [ra, rb] = await Promise.all([handleStripeEvent(a.event, w.deps), handleStripeEvent(b.event, w.deps)]);
  assert.deepEqual([ra.status, rb.status].sort(), ["already_credited", "credited"]);
  assert.equal(w.credits.size, 1);
});

// ---- Decisions still come from decide() -----------------------------------------------------

test("referrer's card → DENY / CARD_FINGERPRINT_MATCH, nothing paid", async () => {
  const ref = uncredited("REF-00004");
  const { event, charge } = eventFor(ref, { fingerprint: ref.referrer_card_fingerprint });
  const w = fakeWorld([ref], charge);
  const r = await handleStripeEvent(event, w.deps);
  assert.equal(r.status, "decided");
  assert.equal(r.decision?.reason_code, "CARD_FINGERPRINT_MATCH");
  assert.equal(w.credits.size, 0);
});

test("billed to referrer's Stripe customer → confirmed by Stripe → DENY / STRIPE_CUSTOMER_MATCH", async () => {
  const ref = uncredited("REF-00008");
  const { event, charge } = eventFor(ref, { customer: ref.referrer_stripe_customer_id });
  const r = await handleStripeEvent(event, fakeWorld([ref], charge).deps);
  assert.equal(r.decision?.reason_code, "STRIPE_CUSTOMER_MATCH");
  assert.equal(r.creditAwarded, false);
});

test("shared device → HOLD / DEVICE_MATCH, nothing paid", async () => {
  const ref = uncredited("REF-00016");
  const { event, charge } = eventFor(ref);
  const w = fakeWorld([ref], charge);
  const r = await handleStripeEvent(event, w.deps);
  assert.equal(r.decision?.decision, "HOLD");
  assert.equal(w.credits.size, 0);
});

test("APPROVE on a plan without an amount → HOLD / UNKNOWN_PLAN, nothing paid", async () => {
  const ref = { ...ref1, plan: "enterprise" };
  const { event, charge } = eventFor(ref);
  const w = fakeWorld([ref], charge);
  const r = await handleStripeEvent(event, w.deps);
  assert.equal(r.decision?.reason_code, "UNKNOWN_PLAN");
  assert.equal(r.decision?.decision, "HOLD");
  assert.equal(w.credits.size, 0);
});

// ---- Payload shapes ---------------------------------------------------------------------------

test("sample payload is an eligible first invoice in the sandbox", () => {
  assert.equal(ineligibility(sample.event, false), null);
});

test("API 2025+ shape: metadata under parent.subscription_details is read", () => {
  const inv = structuredClone(sample.event.data.object) as StripeInvoice;
  const meta = inv.subscription_details!.metadata!;
  delete inv.subscription_details;
  inv.parent = { subscription_details: { metadata: meta } };
  assert.equal(referralMetadata(inv).referral_id, "REF-01287");
});

// ---- Bundle is up to date ---------------------------------------------------------------------

test("supabase/functions/_shared/policy.js matches a fresh build of src/edge.ts", async () => {
  const { buildSync } = await import("esbuild");
  const fresh = buildSync({
    entryPoints: ["src/edge.ts"], bundle: true, format: "esm", platform: "neutral", write: false,
    banner: { js: "// GENERATED by npm run build:function from src/edge.ts. Do not edit." },
  }).outputFiles[0]!.text;
  assert.equal(readFileSync("supabase/functions/_shared/policy.js", "utf8"), fresh, "run npm run build:function");
});
