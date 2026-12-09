/** One row of the referral credit export. Field names match the CSV header exactly. */
export interface ReferralRecord {
  referral_id: string;
  referrer_user_id: string;
  referrer_email: string;
  referrer_workspace_id: string;
  referrer_stripe_customer_id: string;
  referrer_card_fingerprint: string;
  referrer_signup_ip: string;
  referrer_device_id: string;
  invite_sent_at: string;
  invited_email: string;
  invited_email_domain: string;
  invited_user_id: string;
  invited_workspace_id: string;
  workspace_created_at: string;
  invited_signup_ip: string;
  invited_device_id: string;
  invited_stripe_customer_id: string;
  invited_card_fingerprint: string;
  invited_billing_email: string;
  stripe_invoice_id: string;
  first_invoice_paid_at: string;
  first_payment_amount: string;
  plan: string;
  seat_count: string;
  credit_status: string;
  credit_amount: string;
  credited_at: string;
  confirmed_self_invite: string;
}

export type Decision = "DENY" | "HOLD" | "APPROVE";

/**
 * How much a signal says about self-referral.
 * - strong:        enough on its own to deny automatically.
 * - supporting:    real overlap with innocent explanations; needs a human (HOLD).
 * - weak:          recorded for reviewers, never changes the decision.
 * - informational: explicitly NOT evidence of self-referral (names, company domains).
 */
export type Strength = "strong" | "supporting" | "weak" | "informational";

/** One concrete match: which referrer field equalled which invited field, and the value. */
export interface Evidence {
  referrerField: keyof ReferralRecord;
  invitedField: keyof ReferralRecord;
  referrerValue: string;
  invitedValue: string;
}

export interface Signal {
  id: string;
  title: string;
  strength: Strength;
  /** Rule document in rules/ that explains this signal. */
  ruleDoc: string;
  detect(record: ReferralRecord): Evidence[];
}

export interface SignalHit {
  signalId: string;
  title: string;
  strength: Strength;
  evidence: Evidence[];
}

export interface Classification {
  referralId: string;
  decision: Decision;
  /** Human-readable reason, naming the signals that drove the decision. */
  reason: string;
  hits: SignalHit[];
}
