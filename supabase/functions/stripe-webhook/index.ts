// Supabase Edge Function: Stripe `invoice.paid` (first invoice) → referral credit.
//
// URL: https://<project-ref>.supabase.co/functions/v1/stripe-webhook
// Deployed with --no-verify-jwt: Stripe cannot send a Supabase JWT, so the Stripe
// signature check is what authenticates every request.
//
// Secrets (supabase secrets set):
//   STRIPE_SECRET_KEY      sk_test_/rk_test_ (read: Invoices, Charges, PaymentIntents)
//   STRIPE_WEBHOOK_SECRET  whsec_ from the Stripe endpoint
//   STRIPE_LIVEMODE        "true" only in production; anything else accepts test events only
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// All decision and credit logic is in ../_shared/policy.js, bundled from src/edge.ts.
// Writes go through SQL functions (migration 20261216000000) so each award is one transaction.

import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  EventBusyError,
  handleStripeEvent,
  PaymentDetailsMissingError,
  verifyStripeSignature,
} from "../_shared/policy.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const STRIPE_SECRET_KEY = env("STRIPE_SECRET_KEY");
const STRIPE_WEBHOOK_SECRET = env("STRIPE_WEBHOOK_SECRET");
const EXPECT_LIVEMODE = env("STRIPE_LIVEMODE") === "true";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");

// Pinned so invoices fetched here always carry `charge` / `payment_intent`.
const stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2024-06-20", httpClient: Stripe.createFetchHttpClient() });
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

const deps = {
  expectLivemode: EXPECT_LIVEMODE,

  claimEvent: (e: { id: string; type: string; livemode: boolean; invoiceId?: string; referralId?: string }) =>
    rpc<"new" | "done" | "busy">("claim_stripe_event", {
      p_event_id: e.id, p_type: e.type, p_livemode: e.livemode,
      p_invoice_id: e.invoiceId ?? null, p_referral_id: e.referralId ?? null,
    }),

  finishEvent: (id: string, status: string, detail: string) =>
    rpc<void>("finish_stripe_event", { p_event_id: id, p_status: status, p_detail: detail }),

  async getReferral(referralId: string) {
    const { data, error } = await db.from("referrals").select("*").eq("referral_id", referralId).maybeSingle();
    if (error) throw new Error(`read referral: ${error.message}`);
    if (!data) return null;
    const { updated_at: _ignored, ...record } = data;
    return record;
  },

  async getCharge(inv: { id: string; charge?: string | null; payment_intent?: string | null }) {
    let { charge, payment_intent } = inv;
    if (!charge && !payment_intent) {
      // Newer API versions omit these from the event; the pinned version returns them.
      const full = await stripe.invoices.retrieve(inv.id);
      charge = typeof full.charge === "string" ? full.charge : full.charge?.id ?? null;
      payment_intent = typeof full.payment_intent === "string" ? full.payment_intent : full.payment_intent?.id ?? null;
    }
    if (charge) return await stripe.charges.retrieve(charge);
    if (payment_intent) {
      const pi = await stripe.paymentIntents.retrieve(payment_intent, { expand: ["latest_charge"] });
      return typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    }
    return null;
  },

  recordFirstInvoice: (c: unknown) => rpc<{ outcome: string; credit_awarded: boolean }>("record_first_invoice", { p: c }),
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  if (!STRIPE_WEBHOOK_SECRET || !STRIPE_SECRET_KEY || !SUPABASE_URL || !SUPABASE_KEY) {
    return json(500, { error: "function is not configured" });
  }

  const body = await req.text();
  try {
    await verifyStripeSignature(body, req.headers.get("Stripe-Signature"), STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return json(400, { error: err instanceof Error ? err.message : "invalid signature" });
  }

  let event: { id: string };
  try {
    event = JSON.parse(body);
  } catch {
    return json(400, { error: "body is not JSON" });
  }

  try {
    const r = await handleStripeEvent(event as never, deps as never);
    return json(200, {
      received: true,
      status: r.status,
      event_id: r.eventId,
      referral_id: r.referralId ?? null,
      decision: r.decision?.decision ?? null,
      reason_code: r.decision?.reason_code ?? null,
      credit_awarded: r.creditAwarded ?? false,
      detail: r.detail ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof EventBusyError) return json(409, { error: message, event_id: event.id }); // Stripe retries
    console.error(`stripe-webhook ${event.id}: ${message}`);
    try {
      await deps.finishEvent(event.id, "error", message);
    } catch { /* already logged */ }
    const status = err instanceof PaymentDetailsMissingError ? 503 : 500;
    return json(status, { error: "processing failed", event_id: event.id }); // Stripe retries
  }
});
