import { classify } from "./classify.js";
import { SIGNALS } from "./signals/index.js";
import {
  EMPTY_VERIFICATION,
  type Decision,
  type Evidence,
  type ReferralRecord,
  type Signal,
  type SignalHit,
  type Strength,
  type VerificationContext,
  type VerificationStatus,
} from "./types.js";

/**
 * Reason codes, highest priority first. The first code that applies wins;
 * every matched signal is still kept in `matched_signals`.
 *
 * NO_QUALIFYING_PAYMENT is not in the original priority list. It covers referrals
 * with no paid first invoice (no `stripe_invoice_id` or `first_invoice_paid_at`):
 * there is no new paying customer yet, so credit is not earned, but nothing
 * suspicious was found either. Self-referral codes outrank it.
 *
 * UNKNOWN_PLAN is never produced by decide(). The webhook sets it when a referral would be
 * approved but its plan has no amount in REFERRAL_CREDIT (src/credit.ts): held, not paid.
 */
export const REASON_CODES = [
  "CARD_FINGERPRINT_MATCH",
  "STRIPE_CUSTOMER_MATCH",
  "STRIPE_CUSTOMER_UNVERIFIED",
  "BILLING_EMAIL_IS_REFERRER",
  "DEVICE_MATCH",
  "NO_QUALIFYING_PAYMENT",
  "UNKNOWN_PLAN",
  "NO_MATCH",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

export const DECISION_FOR_REASON: Record<ReasonCode, Decision> = {
  CARD_FINGERPRINT_MATCH: "DENY",
  STRIPE_CUSTOMER_MATCH: "DENY",
  STRIPE_CUSTOMER_UNVERIFIED: "HOLD",
  BILLING_EMAIL_IS_REFERRER: "HOLD",
  DEVICE_MATCH: "HOLD",
  NO_QUALIFYING_PAYMENT: "HOLD",
  UNKNOWN_PLAN: "HOLD",
  NO_MATCH: "APPROVE",
};

export const EXPLANATION: Record<ReasonCode, string> = {
  CARD_FINGERPRINT_MATCH: "The invited workspace's first invoice was paid with the referrer's own card.",
  STRIPE_CUSTOMER_MATCH: "The invited workspace was billed to the referrer's own Stripe customer, confirmed in Stripe.",
  STRIPE_CUSTOMER_UNVERIFIED:
    "The export shows the invited workspace billed to the referrer's Stripe customer. Held until the invoice is confirmed in Stripe.",
  BILLING_EMAIL_IS_REFERRER: "Invoices for the invited workspace go to the referrer's email. Held for manual review.",
  DEVICE_MATCH: "Both accounts signed up from the same device. Held for manual review.",
  NO_QUALIFYING_PAYMENT: "No paid first invoice yet, so the invited user is not a new paying customer. Held until payment.",
  UNKNOWN_PLAN: "Would be approved, but the plan has no credit amount configured. Held until one is set.",
  NO_MATCH: "New paying customer with no self-referral signal.",
};

/** One matched signal as stored, including ones that did not decide the outcome. */
export interface MatchedSignal {
  signal: string;
  strength: Strength;
  verification: VerificationStatus;
  /** True for the signal that set the reason code. */
  decisive: boolean;
  evidence: Evidence[];
  check?: string;
}

export interface ReferralDecision {
  referral_id: string;
  decision: Decision;
  reason_code: ReasonCode;
  matched_signals: MatchedSignal[];
  explanation: string;
  evaluated_at: string;
}

/** Which reason code a signal hit supports, if any. Weak, informational and refuted hits support none. */
function reasonFor(hit: SignalHit): ReasonCode | null {
  if (hit.verification === "refuted") return null;
  switch (hit.signalId) {
    case "card-fingerprint-match":
      return hit.verification === "confirmed" ? "CARD_FINGERPRINT_MATCH" : null;
    case "stripe-customer-match":
      return hit.verification === "confirmed" ? "STRIPE_CUSTOMER_MATCH" : "STRIPE_CUSTOMER_UNVERIFIED";
    case "billing-email-is-referrer":
      return "BILLING_EMAIL_IS_REFERRER";
    case "device-match":
      return "DEVICE_MATCH";
    default:
      return null;
  }
}

export function hasQualifyingPayment(r: ReferralRecord): boolean {
  return Boolean(r.stripe_invoice_id?.trim()) && Boolean(r.first_invoice_paid_at?.trim());
}

export interface DecideOptions {
  signals?: readonly Signal[];
  verification?: VerificationContext;
  /** Injected for tests; defaults to now. */
  now?: Date;
}

export function decide(record: ReferralRecord, opts: DecideOptions = {}): ReferralDecision {
  const c = classify(record, opts.signals ?? SIGNALS, opts.verification ?? EMPTY_VERIFICATION);

  type Candidate = { hit: SignalHit | null; code: ReasonCode };
  const candidates: Candidate[] = c.hits
    .map((h) => ({ hit: h, code: reasonFor(h) }))
    .filter((x): x is { hit: SignalHit; code: ReasonCode } => x.code !== null);
  if (!hasQualifyingPayment(record)) candidates.push({ hit: null, code: "NO_QUALIFYING_PAYMENT" });

  const rank = (code: ReasonCode) => REASON_CODES.indexOf(code);
  candidates.sort((a, b) => rank(a.code) - rank(b.code));
  const winner = candidates[0];
  const reason_code: ReasonCode = winner?.code ?? "NO_MATCH";

  const matched_signals: MatchedSignal[] = c.hits.map((h) => ({
    signal: h.signalId,
    strength: h.strength,
    verification: h.verification,
    decisive: winner !== undefined && winner.hit === h,
    evidence: h.evidence,
    ...(h.check ? { check: h.check } : {}),
  }));

  const others = candidates.slice(1).map((x) => x.code).filter((code, i, a) => a.indexOf(code) === i && code !== reason_code);
  let explanation = EXPLANATION[reason_code];
  if (others.length) explanation += ` Also matched: ${others.join(", ")}.`;
  if (c.dataIssues.length) explanation += ` Data issue: ${c.dataIssues.join("; ")}.`;

  return {
    referral_id: record.referral_id,
    decision: DECISION_FOR_REASON[reason_code],
    reason_code,
    matched_signals,
    explanation,
    evaluated_at: (opts.now ?? new Date()).toISOString(),
  };
}

/** Evaluate every referral. Throws on duplicate or empty referral IDs so each gets exactly one decision. */
export function decideAll(records: readonly ReferralRecord[], opts: DecideOptions = {}): ReferralDecision[] {
  const now = opts.now ?? new Date();
  const seen = new Set<string>();
  for (const r of records) {
    if (!r.referral_id) throw new Error("Record without referral_id");
    if (seen.has(r.referral_id)) throw new Error(`Duplicate referral_id ${r.referral_id}`);
    seen.add(r.referral_id);
  }
  return records.map((r) => decide(r, { ...opts, now }));
}
