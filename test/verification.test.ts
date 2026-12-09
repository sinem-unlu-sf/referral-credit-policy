import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { classify } from "../src/classify.js";
import { SIGNALS } from "../src/signals/index.js";
import { loadVerifications } from "../src/verifications.js";
import { byId } from "./fixtures.js";

// The contexts below are hypothetical lookups for testing, not confirmed Stripe facts.
const r8 = byId("REF-00008");
const r20 = byId("REF-00020");
const ctx = (invoice: string, customer: string) => ({ invoiceCustomers: { [invoice]: customer } });

test("REF-00008 unverified: HOLD, check names the invoice and customer", () => {
  const c = classify(r8);
  assert.equal(c.decision, "HOLD");
  assert.match(c.reason, /DENY once verified/);
  assert.deepEqual(c.pendingChecks, [
    "Confirm in Stripe that this invoice was charged to the referrer's customer: in_1QxR7bT150008110008Kd8sV → cus_RfQ8mZ110008Lp",
  ]);
});

test("REF-00008 confirmed: invoice charged to the referrer's customer → DENY", () => {
  const c = classify(r8, SIGNALS, ctx(r8.stripe_invoice_id, r8.referrer_stripe_customer_id));
  assert.equal(c.decision, "DENY");
  assert.deepEqual(c.pendingChecks, []);
});

test("REF-00008 refuted: invoice charged elsewhere → data issue, signal ignored, APPROVE", () => {
  const c = classify(r8, SIGNALS, ctx(r8.stripe_invoice_id, "cus_Hb3Wn8150008Tq"));
  assert.equal(c.decision, "APPROVE");
  assert.equal(c.dataIssues.length, 1);
  assert.equal(c.hits.find((h) => h.signalId === "stripe-customer-match")?.verification, "refuted");
});

test("REF-00020: the card match denies without waiting for the Stripe check", () => {
  const c = classify(r20);
  assert.equal(c.decision, "DENY");
  assert.deepEqual(c.pendingChecks, []);
  assert.equal(c.hits.find((h) => h.signalId === "stripe-customer-match")?.verification, "pending");
});

test("refuted Stripe match still leaves supporting signals in force", () => {
  const record = { ...r8, invited_device_id: r8.referrer_device_id };
  const c = classify(record, SIGNALS, ctx(r8.stripe_invoice_id, "cus_Hb3Wn8150008Tq"));
  assert.equal(c.decision, "HOLD");
});

test("loadVerifications rejects malformed entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "verif-"));
  const bad = join(dir, "v.json");
  writeFileSync(bad, JSON.stringify({ invoiceCustomers: { "not-an-invoice": "cus_x" } }));
  assert.throws(() => loadVerifications(bad));
  assert.deepEqual(loadVerifications(join(dir, "missing.json")).invoiceCustomers, {});
});
