import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/** Invoices for the invited workspace go to the referrer's own email address. */
export const billingEmailIsReferrer: Signal = {
  id: "billing-email-is-referrer",
  title: "Invited billing email is the referrer's email",
  strength: "supporting",
  ruleDoc: "rules/03-billing-email-is-referrer.md",
  detect: (r) => exactMatch(r, "referrer_email", "invited_billing_email"),
};
