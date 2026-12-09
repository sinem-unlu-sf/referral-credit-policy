import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/** Invited workspace is billed to the referrer's own Stripe customer: no new paying customer. */
export const stripeCustomerMatch: Signal = {
  id: "stripe-customer-match",
  title: "Same Stripe customer ID",
  strength: "strong",
  ruleDoc: "rules/02-stripe-customer-match.md",
  detect: (r) => exactMatch(r, "referrer_stripe_customer_id", "invited_stripe_customer_id"),
};
