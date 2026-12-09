import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/**
 * Invited workspace is billed to the referrer's own Stripe customer: no new paying customer.
 * The customer ID comes from a join in the export, so it only denies once the invoice is
 * confirmed (in Stripe) to have been charged to that customer.
 */
export const stripeCustomerMatch: Signal = {
  id: "stripe-customer-match",
  title: "Same Stripe customer ID",
  strength: "strong",
  ruleDoc: "rules/02-stripe-customer-match.md",
  detect: (r) => exactMatch(r, "referrer_stripe_customer_id", "invited_stripe_customer_id"),
  verification: {
    check: "Confirm in Stripe that this invoice was charged to the referrer's customer",
    subject: (r) => `${r.stripe_invoice_id} → ${r.referrer_stripe_customer_id}`,
    status: (r, ctx) => {
      const actual = ctx.invoiceCustomers[r.stripe_invoice_id];
      if (!actual) return "pending";
      return actual === r.referrer_stripe_customer_id ? "confirmed" : "refuted";
    },
  },
};
