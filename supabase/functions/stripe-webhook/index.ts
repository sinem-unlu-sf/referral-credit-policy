// Supabase Edge Function: Stripe `invoice.paid` → referral credit decision.
//
// URL: https://<project-ref>.supabase.co/functions/v1/stripe-webhook
// Deployed with --no-verify-jwt: Stripe cannot send a Supabase JWT, so the Stripe
// signature check below is what authenticates every request.
//
// Secrets (supabase secrets set): STRIPE_SECRET_KEY (sk_test_/rk_test_, read Charges +
// PaymentIntents), STRIPE_WEBHOOK_SECRET (whsec_). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// All decision logic lives in ../_shared/policy.js, bundled from src/webhook.ts.

import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleStripeEvent } from "../_shared/policy.js";

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const STRIPE_WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2024-06-20", httpClient: Stripe.createFetchHttpClient() });
const crypto = Stripe.createSubtleCryptoProvider();
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const FINAL = new Set(["processed", "ignored", "referral_not_found", "metadata_mismatch"]);

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

const deps = {
  async claimEvent(e: { id: string; type: string; livemode: boolean; invoiceId?: string; referralId?: string }) {
    const inserted = await must(
      db.from("stripe_webhook_events")
        .upsert(
          { event_id: e.id, type: e.type, livemode: e.livemode, invoice_id: e.invoiceId ?? null, referral_id: e.referralId ?? null, status: "received" },
          { onConflict: "event_id", ignoreDuplicates: true },
        )
        .select("event_id"),
      "claim event",
    );
    if (inserted && inserted.length) return "new" as const;
    const row = await must(db.from("stripe_webhook_events").select("status").eq("event_id", e.id).single(), "read event");
    if (FINAL.has(row.status)) return "done" as const;
    // A previous attempt failed or never finished: process it again.
    await must(db.from("stripe_webhook_events").update({ status: "received", detail: null }).eq("event_id", e.id), "reclaim event");
    return "new" as const;
  },

  async finishEvent(id: string, o: { status: string; decision?: { decision: string; reason_code: string }; detail?: string }) {
    await must(
      db.from("stripe_webhook_events").update({
        status: o.status,
        decision: o.decision?.decision ?? null,
        reason_code: o.decision?.reason_code ?? null,
        detail: o.detail ?? null,
        processed_at: new Date().toISOString(),
      }).eq("event_id", id),
      "finish event",
    );
  },

  async getReferral(referralId: string) {
    const { data, error } = await db.from("referrals").select("*").eq("referral_id", referralId).maybeSingle();
    if (error) throw new Error(`read referral: ${error.message}`);
    if (!data) return null;
    const { updated_at: _ignored, ...record } = data;
    return record;
  },

  async getCharge(inv: { charge?: string | null; payment_intent?: string | null }) {
    if (inv.charge) return await stripe.charges.retrieve(inv.charge);
    if (inv.payment_intent) {
      const pi = await stripe.paymentIntents.retrieve(inv.payment_intent, { expand: ["latest_charge"] });
      return typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    }
    return null;
  },

  async saveReferral(r: Record<string, string>) {
    await must(db.from("referrals").upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: "referral_id" }), "save referral");
  },

  async saveDecision(d: Record<string, unknown>) {
    await must(db.from("referral_credit_decisions").upsert(d, { onConflict: "referral_id" }), "save decision");
  },
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  if (!STRIPE_WEBHOOK_SECRET || !STRIPE_SECRET_KEY || !SUPABASE_URL || !SUPABASE_KEY) {
    return json(500, { error: "function is not configured" });
  }

  const signature = req.headers.get("Stripe-Signature");
  if (!signature) return json(400, { error: "missing Stripe-Signature header" });

  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, STRIPE_WEBHOOK_SECRET, undefined, crypto);
  } catch {
    return json(400, { error: "invalid signature" });
  }

  try {
    const result = await handleStripeEvent(event as never, deps as never);
    return json(200, {
      received: true,
      status: result.status,
      event_id: result.eventId,
      referral_id: result.referralId ?? null,
      decision: result.decision?.decision ?? null,
      reason_code: result.decision?.reason_code ?? null,
      detail: result.detail ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`stripe-webhook ${event.id}: ${message}`);
    try {
      await deps.finishEvent(event.id, { status: "error", detail: message });
    } catch { /* logged above */ }
    // 500 makes Stripe retry; the event row lets the retry run again.
    return json(500, { error: "processing failed", event_id: event.id });
  }
});
