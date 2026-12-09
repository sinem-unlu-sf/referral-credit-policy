import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, classifyAll } from "../src/classify.js";
import { loadVerifications } from "../src/verifications.js";
import { byId, records } from "./fixtures.js";

const EXPECTED: Record<string, "DENY" | "HOLD"> = {
  "REF-00004": "DENY", // card fingerprint
  "REF-00008": "HOLD", // Stripe customer, pending invoice verification
  "REF-00020": "DENY", // card (+ Stripe customer, device, IP, billing email)
  "REF-00024": "DENY", // card fingerprint
  "REF-00028": "HOLD", // Stripe customer, pending invoice verification
  "REF-00012": "HOLD", // billing email
  "REF-00032": "HOLD", // billing email
  "REF-00016": "HOLD", // device only
  "REF-00036": "HOLD", // device only
};

test("export has 40 records with 28 columns", () => {
  assert.equal(records.length, 40);
  assert.equal(Object.keys(records[0]!).length, 28);
});

test("every record gets the expected decision; all others are APPROVE", () => {
  for (const c of classifyAll(records)) {
    assert.equal(c.decision, EXPECTED[c.referralId] ?? "APPROVE", c.referralId);
  }
});

test("no record labelled confirmed_self_invite=false is denied or held", () => {
  for (const r of records.filter((x) => x.confirmed_self_invite === "false")) {
    assert.equal(classify(r).decision, "APPROVE", r.referral_id);
  }
});

test("every record labelled confirmed_self_invite=true is denied or held", () => {
  for (const r of records.filter((x) => x.confirmed_self_invite === "true")) {
    assert.notEqual(classify(r).decision, "APPROVE", r.referral_id);
  }
});

test("the classifier ignores the confirmed_self_invite label", () => {
  for (const r of records) {
    const flipped = { ...r, confirmed_self_invite: r.confirmed_self_invite === "true" ? "false" : "true" };
    assert.equal(classify(flipped).decision, classify(r).decision, r.referral_id);
  }
});

test("REF-00004: shared surname is recorded but the card match decides", () => {
  const c = classify(byId("REF-00004"));
  assert.deepEqual(c.hits.map((h) => h.signalId).sort(), ["card-fingerprint-match", "shared-last-name"]);
});

test("REF-00034: same company domain as REF-00024's referrer, no other signal → APPROVE", () => {
  const c = classify(byId("REF-00034"));
  assert.equal(c.decision, "APPROVE");
  assert.deepEqual(c.hits.map((h) => h.signalId), ["same-company-domain"]);
});

test("REF-00004 and REF-00008 become APPROVE once the payment overlap is removed (surname alone is not evidence)", () => {
  const r4 = byId("REF-00004");
  assert.equal(classify({ ...r4, invited_card_fingerprint: "Pm42ZsNe150004Cr" }).decision, "APPROVE");
  const r8 = byId("REF-00008");
  assert.equal(classify({ ...r8, invited_stripe_customer_id: "cus_Hb3Wn8150008Tq" }).decision, "APPROVE");
});

test("the committed verifications file is valid and confirms nothing yet", () => {
  assert.deepEqual(loadVerifications().invoiceCustomers, {});
});
