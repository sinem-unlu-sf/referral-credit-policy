/**
 * Stripe `invoice.paid` → credit decision. Pure logic with injected I/O, so the same code
 * runs in Node tests and in the Supabase Edge Function (supabase/functions/stripe-webhook).
 */
import { decide, type ReferralDecision } from "./decision.js";
import type { ReferralRecord, VerificationContext } from "./types.js";

// ---- The parts of Stripe objects we read (Stripe sends much more) --------------

export interface StripeMetadata {
  referral_id?: string;
  referrer_user_id?: string;
  invited_workspace_id?: string;
  plan?: string;
}

export interface StripeInvoice {
  id: string;
  customer: string | null;
  customer_email: string | null;
  billing_reason: string | null;
  status: string | null;
  paid?: boolean;
  amount_paid: number;
  currency?: string;
  charge?: string | null;
  payment_intent?: string | null;
  status_transitions?: { paid_at?: number | null };
  lines?: { data?: Array<{ quantity?: number | null; type?: string }> };
  subscription_details?: { metadata?: StripeMetadata | null } | null;
  /** API versions from 2025 move subscription details under `parent`. */
  parent?: { subscription_details?: { metadata?: StripeMetadata | null } | null } | null;
}

export interface StripeCharge {
  id: string;
  status: string;
  paid?: boolean;
  refunded?: boolean;
  disputed?: boolean;
  payment_method_details?: { card?: { fingerprint?: string | null } | null } | null;
}

export interface StripeEvent {
  id: string;
  type: string;
  livemode: boolean;
  data: { object: unknown };
}

// ---- Outcome --------------------------------------------------------------------

export type WebhookStatus =
  | "processed"
  | "duplicate"
  | "ignored"
  | "referral_not_found"
  | "metadata_mismatch";

export interface WebhookResult {
  status: WebhookStatus;
  eventId: string;
  referralId?: string;
  decision?: ReferralDecision;
  detail?: string;
}

/** I/O the handler needs. The Edge Function implements these with Supabase and Stripe. */
export interface WebhookDeps {
  /** Record the event; "done" if it was already handled, so redeliveries are no-ops. */
  claimEvent(e: { id: string; type: string; livemode: boolean; invoiceId?: string; referralId?: string }): Promise<"new" | "done">;
  finishEvent(id: string, outcome: { status: Exclude<WebhookStatus, "duplicate">; decision?: ReferralDecision; detail?: string }): Promise<void>;
  getReferral(referralId: string): Promise<ReferralRecord | null>;
  /** The charge that paid the invoice (for the card fingerprint), or null if there is none. */
  getCharge(invoice: StripeInvoice): Promise<StripeCharge | null>;
  saveReferral(r: ReferralRecord): Promise<void>;
  saveDecision(d: ReferralDecision): Promise<void>;
  now?: () => Date;
}

// ---- Pure helpers ---------------------------------------------------------------

export function referralMetadata(invoice: StripeInvoice): StripeMetadata {
  return invoice.subscription_details?.metadata ?? invoice.parent?.subscription_details?.metadata ?? {};
}

/** Why this event cannot be a referral's first paid invoice, or null if it can. */
export function ineligibility(event: StripeEvent): string | null {
  if (event.type !== "invoice.paid") return `event type ${event.type} is not invoice.paid`;
  const inv = event.data.object as StripeInvoice;
  if (inv.billing_reason !== "subscription_create") return `billing_reason ${inv.billing_reason} is not a first invoice`;
  if (inv.status !== "paid") return `invoice status ${inv.status} is not paid`;
  if (!(inv.amount_paid > 0)) return "invoice amount_paid is 0: no paying customer";
  if (!referralMetadata(inv).referral_id) return "invoice has no referral_id metadata";
  return null;
}

/** Metadata fields that disagree with the stored referral. */
export function metadataMismatches(meta: StripeMetadata, r: ReferralRecord): string[] {
  const out: string[] = [];
  if (meta.referrer_user_id && meta.referrer_user_id !== r.referrer_user_id)
    out.push(`referrer_user_id ${meta.referrer_user_id} ≠ ${r.referrer_user_id}`);
  if (meta.invited_workspace_id && meta.invited_workspace_id !== r.invited_workspace_id)
    out.push(`invited_workspace_id ${meta.invited_workspace_id} ≠ ${r.invited_workspace_id}`);
  return out;
}

/** Overwrite the payment fields of a stored referral with what Stripe says. */
export function applyStripePayment(r: ReferralRecord, inv: StripeInvoice, charge: StripeCharge | null): ReferralRecord {
  const paidAt = inv.status_transitions?.paid_at;
  const seats = (inv.lines?.data ?? [])
    .filter((l) => !l.type || l.type === "subscription")
    .reduce((n, l) => n + (l.quantity ?? 0), 0);
  const chargeOk = charge && charge.status === "succeeded" && !charge.refunded && !charge.disputed;
  return {
    ...r,
    stripe_invoice_id: inv.id,
    first_invoice_paid_at: paidAt ? new Date(paidAt * 1000).toISOString().slice(0, 10) : "",
    first_payment_amount: (inv.amount_paid / 100).toFixed(2),
    invited_stripe_customer_id: inv.customer ?? "",
    invited_billing_email: inv.customer_email ?? r.invited_billing_email,
    // Only a settled charge counts as card evidence; otherwise leave it empty (never a match).
    invited_card_fingerprint: chargeOk ? charge.payment_method_details?.card?.fingerprint ?? "" : "",
    seat_count: seats > 0 ? String(seats) : r.seat_count,
    plan: referralMetadata(inv).plan || r.plan,
  };
}

/** The invoice's customer comes from Stripe itself, so it confirms or refutes a Stripe customer match. */
export function verificationFromInvoice(inv: StripeInvoice): VerificationContext {
  return { invoiceCustomers: inv.customer ? { [inv.id]: inv.customer } : {} };
}

// ---- Handler --------------------------------------------------------------------

/** Handle one verified Stripe event. Throws on I/O failure so the caller answers 500 and Stripe retries. */
export async function handleStripeEvent(event: StripeEvent, deps: WebhookDeps): Promise<WebhookResult> {
  const inv = event.data.object as StripeInvoice;
  const isInvoice = event.type.startsWith("invoice.");
  const referralId = isInvoice ? referralMetadata(inv).referral_id : undefined;

  const claim = await deps.claimEvent({
    id: event.id,
    type: event.type,
    livemode: event.livemode,
    ...(isInvoice ? { invoiceId: inv.id } : {}),
    ...(referralId ? { referralId } : {}),
  });
  if (claim === "done") return { status: "duplicate", eventId: event.id, ...(referralId ? { referralId } : {}) };

  const why = ineligibility(event);
  if (why) {
    await deps.finishEvent(event.id, { status: "ignored", detail: why });
    return { status: "ignored", eventId: event.id, detail: why };
  }

  const meta = referralMetadata(inv);
  const stored = await deps.getReferral(meta.referral_id!);
  if (!stored) {
    const detail = `referral ${meta.referral_id} is not in public.referrals`;
    await deps.finishEvent(event.id, { status: "referral_not_found", detail });
    return { status: "referral_not_found", eventId: event.id, referralId: meta.referral_id!, detail };
  }

  const mismatches = metadataMismatches(meta, stored);
  if (mismatches.length) {
    const detail = `metadata disagrees with stored referral: ${mismatches.join("; ")}`;
    await deps.finishEvent(event.id, { status: "metadata_mismatch", detail });
    return { status: "metadata_mismatch", eventId: event.id, referralId: stored.referral_id, detail };
  }

  const charge = await deps.getCharge(inv);
  const record = applyStripePayment(stored, inv, charge);
  const decision = decide(record, { verification: verificationFromInvoice(inv), now: deps.now?.() ?? new Date() });

  await deps.saveReferral(record);
  await deps.saveDecision(decision);
  await deps.finishEvent(event.id, { status: "processed", decision });
  return { status: "processed", eventId: event.id, referralId: record.referral_id, decision };
}
