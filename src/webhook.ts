/**
 * Stripe `invoice.paid` (first invoice) → referral credit decision and award.
 *
 * Pure logic with injected I/O: the same code runs in Node tests and in the Supabase Edge
 * Function (supabase/functions/stripe-webhook), bundled by `npm run build:function`.
 *
 * Rules come from decide() (src/decision.ts); the amount from REFERRAL_CREDIT (src/credit.ts).
 * The webhook never decides on its own, and never trusts metadata over the stored referral.
 */
import { creditFor } from "./credit.js";
import { decide, DECISION_FOR_REASON, EXPLANATION, type ReferralDecision } from "./decision.js";
import type { ReferralRecord, VerificationContext } from "./types.js";

// ---- The parts of Stripe objects we read --------------------------------------------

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
  amount_paid: number;
  amount_remaining?: number;
  total?: number;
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
  amount?: number;
  amount_refunded?: number;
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

// ---- What gets stored -------------------------------------------------------------------

/** The first payment as read from Stripe: cents and UTC. Card fingerprint only, never card data. */
export interface FirstPayment {
  stripe_invoice_id: string;
  first_invoice_paid_at: string;
  first_payment_amount_cents: number;
  currency: string;
  seat_count: number | null;
  plan: string;
  invited_stripe_customer_id: string;
  invited_billing_email: string;
  invited_card_fingerprint: string;
  payment_status: "succeeded";
  livemode: boolean;
}

export interface FirstInvoiceCommit {
  event_id: string;
  referral_id: string;
  referral: ReferralRecord;
  payment: FirstPayment;
  decision: ReferralDecision;
  /** Set only for APPROVE with a configured amount. */
  credit: { amount_cents: number; currency: string } | null;
}

/** Written atomically by the database (record_first_invoice). */
export type CommitOutcome = "credited" | "decided" | "already_credited" | "referral_already_paid";

export type WebhookStatus =
  | CommitOutcome
  | "duplicate"
  | "ignored"
  | "referral_not_found"
  | "metadata_mismatch"
  | "payment_not_settled"
  | "payment_mismatch";

export interface WebhookResult {
  status: WebhookStatus;
  eventId: string;
  referralId?: string;
  decision?: ReferralDecision;
  creditAwarded?: boolean;
  detail?: string;
}

/** Another delivery of this event is being processed: answer 5xx so Stripe retries later. */
export class EventBusyError extends Error {}
/** Payment details could not be read from Stripe: nothing is written, Stripe retries. */
export class PaymentDetailsMissingError extends Error {}

export interface WebhookDeps {
  /** true in production (only live events count), false in the sandbox (only test events count). */
  expectLivemode: boolean;
  claimEvent(e: { id: string; type: string; livemode: boolean; invoiceId?: string; referralId?: string }): Promise<"new" | "done" | "busy">;
  finishEvent(id: string, status: Exclude<WebhookStatus, CommitOutcome | "duplicate">, detail: string): Promise<void>;
  getReferral(referralId: string): Promise<ReferralRecord | null>;
  /** The charge that paid the invoice, fetched from Stripe if the payload doesn't link one. */
  getCharge(invoice: StripeInvoice): Promise<StripeCharge | null>;
  /** One transaction: first payment + decision + credit, under a lock on the referral. */
  recordFirstInvoice(c: FirstInvoiceCommit): Promise<{ outcome: CommitOutcome; credit_awarded: boolean }>;
  now?: () => Date;
}

// ---- Checks ---------------------------------------------------------------------------------

export function referralMetadata(invoice: StripeInvoice): StripeMetadata {
  return invoice.subscription_details?.metadata ?? invoice.parent?.subscription_details?.metadata ?? {};
}

/** Why this event cannot be a referral's first paid invoice, or null if it can. */
export function ineligibility(event: StripeEvent, expectLivemode: boolean): string | null {
  if (event.type !== "invoice.paid") return `event type ${event.type} is not invoice.paid`;
  if (event.livemode !== expectLivemode)
    return `livemode ${event.livemode} does not match this environment (expects ${expectLivemode})`;
  const inv = event.data.object as StripeInvoice | null;
  if (!inv || typeof inv !== "object" || !inv.id) return "event has no invoice";
  if (inv.billing_reason !== "subscription_create") return `billing_reason ${inv.billing_reason} is not a first invoice`;
  // `paid` is deprecated in newer API versions; status is authoritative.
  if (inv.status !== "paid") return `invoice status ${inv.status} is not paid`;
  if (!Number.isInteger(inv.amount_paid) || inv.amount_paid <= 0) return "invoice amount_paid is missing or 0: no paying customer";
  if (inv.amount_remaining !== undefined && inv.amount_remaining !== 0) return `invoice has ${inv.amount_remaining} still due`;
  if (inv.total !== undefined && inv.total !== inv.amount_paid) return `invoice total ${inv.total} ≠ amount_paid ${inv.amount_paid}`;
  if (!inv.customer) return "invoice has no customer";
  if (!inv.status_transitions?.paid_at) return "invoice has no paid_at";
  if (!referralMetadata(inv).referral_id) return "invoice has no referral_id metadata";
  return null;
}

/** Metadata that disagrees with the stored referral. The stored referral is authoritative. */
export function metadataMismatches(meta: StripeMetadata, r: ReferralRecord): string[] {
  const out: string[] = [];
  if (!meta.referrer_user_id || meta.referrer_user_id !== r.referrer_user_id)
    out.push(`referrer_user_id ${meta.referrer_user_id ?? "(missing)"} ≠ ${r.referrer_user_id}`);
  if (!meta.invited_workspace_id || meta.invited_workspace_id !== r.invited_workspace_id)
    out.push(`invited_workspace_id ${meta.invited_workspace_id ?? "(missing)"} ≠ ${r.invited_workspace_id}`);
  if (meta.plan && r.plan && meta.plan.toLowerCase() !== r.plan.toLowerCase())
    out.push(`plan ${meta.plan} ≠ ${r.plan}`);
  return out;
}

/** Why the charge doesn't prove a settled payment of this invoice, or null if it does. */
export function paymentProblem(inv: StripeInvoice, charge: StripeCharge): { status: "payment_not_settled" | "payment_mismatch"; detail: string } | null {
  if (charge.status !== "succeeded") return { status: "payment_not_settled", detail: `charge status ${charge.status}` };
  if (charge.refunded || (charge.amount_refunded ?? 0) > 0)
    return { status: "payment_not_settled", detail: `charge refunded (${charge.amount_refunded ?? "full"})` };
  if (charge.disputed) return { status: "payment_not_settled", detail: "charge disputed" };
  if (charge.amount !== undefined && charge.amount !== inv.amount_paid)
    return { status: "payment_mismatch", detail: `charge amount ${charge.amount} ≠ invoice amount_paid ${inv.amount_paid}` };
  return null;
}

function seatCount(inv: StripeInvoice): number | null {
  const n = (inv.lines?.data ?? []).filter((l) => !l.type || l.type === "subscription").reduce((s, l) => s + (l.quantity ?? 0), 0);
  return n > 0 ? n : null;
}

export function firstPayment(inv: StripeInvoice, charge: StripeCharge, livemode: boolean, plan: string): FirstPayment {
  return {
    stripe_invoice_id: inv.id,
    first_invoice_paid_at: new Date(inv.status_transitions!.paid_at! * 1000).toISOString(),
    first_payment_amount_cents: inv.amount_paid,
    currency: (inv.currency ?? "").toLowerCase(),
    seat_count: seatCount(inv),
    plan,
    invited_stripe_customer_id: inv.customer ?? "",
    invited_billing_email: inv.customer_email ?? "",
    invited_card_fingerprint: charge.payment_method_details?.card?.fingerprint ?? "",
    payment_status: "succeeded",
    livemode,
  };
}

/** The stored referral with its payment fields replaced by Stripe's (export format, for decide()). */
export function applyStripePayment(r: ReferralRecord, p: FirstPayment): ReferralRecord {
  return {
    ...r,
    stripe_invoice_id: p.stripe_invoice_id,
    first_invoice_paid_at: p.first_invoice_paid_at.slice(0, 10),
    first_payment_amount: (p.first_payment_amount_cents / 100).toFixed(2),
    invited_stripe_customer_id: p.invited_stripe_customer_id,
    invited_billing_email: p.invited_billing_email || r.invited_billing_email,
    invited_card_fingerprint: p.invited_card_fingerprint,
    seat_count: p.seat_count ? String(p.seat_count) : r.seat_count,
    plan: p.plan,
  };
}

/** The invoice's customer comes from Stripe itself, so it confirms or refutes a Stripe customer match. */
export function verificationFromInvoice(inv: StripeInvoice): VerificationContext {
  return { invoiceCustomers: inv.customer ? { [inv.id]: inv.customer } : {} };
}

/** APPROVE without a configured amount is held as UNKNOWN_PLAN; nothing is paid. */
function withCredit(d: ReferralDecision, plan: string): { decision: ReferralDecision; credit: FirstInvoiceCommit["credit"] } {
  if (d.decision !== "APPROVE") return { decision: d, credit: null };
  const credit = creditFor(plan);
  if (credit) return { decision: d, credit };
  return {
    decision: { ...d, decision: DECISION_FOR_REASON.UNKNOWN_PLAN, reason_code: "UNKNOWN_PLAN", explanation: `${EXPLANATION.UNKNOWN_PLAN} Plan: ${plan || "(empty)"}.` },
    credit: null,
  };
}

// ---- Handler -----------------------------------------------------------------------------------

/**
 * Handle one signature-verified Stripe event.
 * Throws EventBusyError / PaymentDetailsMissingError / I/O errors: the caller answers 5xx and Stripe retries.
 */
export async function handleStripeEvent(event: StripeEvent, deps: WebhookDeps): Promise<WebhookResult> {
  const inv = (event.data?.object ?? {}) as StripeInvoice;
  const isInvoice = typeof event.type === "string" && event.type.startsWith("invoice.");
  const referralId = isInvoice ? referralMetadata(inv).referral_id : undefined;
  const base = { eventId: event.id, ...(referralId ? { referralId } : {}) };

  const claim = await deps.claimEvent({
    id: event.id, type: event.type, livemode: event.livemode,
    ...(isInvoice && inv.id ? { invoiceId: inv.id } : {}),
    ...(referralId ? { referralId } : {}),
  });
  if (claim === "done") return { status: "duplicate", ...base };
  if (claim === "busy") throw new EventBusyError(`event ${event.id} is being processed by another delivery`);

  const stop = async (status: Exclude<WebhookStatus, CommitOutcome | "duplicate">, detail: string): Promise<WebhookResult> => {
    await deps.finishEvent(event.id, status, detail);
    return { status, ...base, detail };
  };

  const why = ineligibility(event, deps.expectLivemode);
  if (why) return stop("ignored", why);

  const stored = await deps.getReferral(referralId!);
  if (!stored) return stop("referral_not_found", `referral ${referralId} is not in public.referrals`);

  const mismatches = metadataMismatches(referralMetadata(inv), stored);
  if (mismatches.length) return stop("metadata_mismatch", `metadata disagrees with stored referral: ${mismatches.join("; ")}`);

  const charge = await deps.getCharge(inv);
  if (!charge) throw new PaymentDetailsMissingError(`no charge found for invoice ${inv.id}`);
  const problem = paymentProblem(inv, charge);
  if (problem) return stop(problem.status, problem.detail);

  const plan = stored.plan; // stored referral is authoritative; metadata was cross-checked above
  const payment = firstPayment(inv, charge, event.livemode, plan);
  const record = applyStripePayment(stored, payment);
  const decided = decide(record, { verification: verificationFromInvoice(inv), now: deps.now?.() ?? new Date() });
  const { decision, credit } = withCredit(decided, plan);

  const { outcome, credit_awarded } = await deps.recordFirstInvoice({
    event_id: event.id, referral_id: stored.referral_id, referral: record, payment, decision, credit,
  });
  return { status: outcome, ...base, decision, creditAwarded: credit_awarded };
}
