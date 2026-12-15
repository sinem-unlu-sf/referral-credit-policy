/** How much an APPROVE pays, per plan, in cents. The only place the credit amount is set. */
export const REFERRAL_CREDIT = { currency: "usd", amountCents: { plus: 1000, business: 2000 } } as const;

export type CreditPlan = keyof typeof REFERRAL_CREDIT.amountCents;

/** Credit for a plan, or null if the plan has no amount (the referral is then held, not paid). */
export function creditFor(plan: string): { amount_cents: number; currency: string } | null {
  const cents = (REFERRAL_CREDIT.amountCents as Record<string, number>)[plan.trim().toLowerCase()];
  return cents ? { amount_cents: cents, currency: REFERRAL_CREDIT.currency } : null;
}
