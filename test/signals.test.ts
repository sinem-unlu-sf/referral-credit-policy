import { test } from "node:test";
import assert from "node:assert/strict";
import { classify } from "../src/classify.js";
import { byId } from "./fixtures.js";

// Start from a clean APPROVE record and change one field at a time.
const base = byId("REF-00001");

test("baseline record has no signals", () => {
  assert.equal(classify(base).hits.length, 0);
});

test("device match alone → HOLD", () => {
  assert.equal(classify({ ...base, invited_device_id: base.referrer_device_id }).decision, "HOLD");
});

test("signup IP match alone → APPROVE (recorded as weak)", () => {
  const c = classify({ ...base, invited_signup_ip: base.referrer_signup_ip });
  assert.equal(c.decision, "APPROVE");
  assert.equal(c.hits[0]?.strength, "weak");
});

test("card fingerprint match alone → DENY", () => {
  assert.equal(classify({ ...base, invited_card_fingerprint: base.referrer_card_fingerprint }).decision, "DENY");
});

test("Stripe customer match alone, unverified → HOLD with a pending check", () => {
  const c = classify({ ...base, invited_stripe_customer_id: base.referrer_stripe_customer_id });
  assert.equal(c.decision, "HOLD");
  assert.equal(c.pendingChecks.length, 1);
  assert.ok(c.pendingChecks[0]!.includes(base.stripe_invoice_id));
});

test("billing email equal to referrer email alone → HOLD", () => {
  assert.equal(classify({ ...base, invited_billing_email: base.referrer_email }).decision, "HOLD");
});

test("matching last name alone → APPROVE", () => {
  const c = classify({ ...base, invited_email: "someone.wright150001@gmail.com" });
  assert.equal(c.decision, "APPROVE");
  assert.equal(c.hits[0]?.signalId, "shared-last-name");
});

test("shared public mailbox domain is not a company-domain match", () => {
  const r = byId("REF-00030"); // finn.cooper@outlook.com -> gmail; use a gmail→gmail pair:
  const c = classify({ ...r, referrer_email: "x.y@gmail.com" });
  assert.ok(!c.hits.some((h) => h.signalId === "same-company-domain"));
});

test("matching is case- and whitespace-insensitive", () => {
  const c = classify({ ...base, invited_billing_email: ` ${base.referrer_email.toUpperCase()} ` });
  assert.equal(c.decision, "HOLD");
});
