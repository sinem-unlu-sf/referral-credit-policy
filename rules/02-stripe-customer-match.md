# Rule 02: Same Stripe customer ID → DENY

| | |
|---|---|
| **Matching attributes** | `referrer_stripe_customer_id` = `invited_stripe_customer_id` |
| **Strength** | Strong |
| **Decision** | **DENY** (automatic), after one data check (below) |
| **Implementation** | `src/signals/stripeCustomer.ts` |

## What the evidence shows

The brief asked for a recommendation on this signal. This export has two records where the invited workspace has the **referrer's own Stripe customer ID** while the **card fingerprints differ**:

| Referral | Referrer | Invited | Shared Stripe customer | Referrer card | Invited card |
|---|---|---|---|---|---|
| REF-00008 | leo.anderson@brightforge.io | ethan.anderson150008@outlook.com | `cus_RfQ8mZ110008Lp` | `Xt93KpQa110008Wz` | `Pm42ZsNe150008Cr` |
| REF-00028 | leo.anderson@brightforge.io | leo.anderson.new150028@gmail.com | `cus_RfQ8mZ110008Lp` | `Xt93KpQa110008Wz` | `Pm42ZsNe150028Cr` |

REF-00020 matches as well (`cus_RfQ8mZ110010Lp`), together with the card.

A Stripe customer is the **billing account**, and it can hold several cards. If the invited workspace is billed to the referrer's customer, the referrer's account paid the invoice. Only the card on that account was different. The card rule cannot catch this case, because the fingerprints differ.

## Why DENY and not HOLD

- **What the signal shows:** a shared device or a billing email set to the referrer's address shows that two accounts are *close* to each other. A shared Stripe customer shows that **no new paying customer exists**. Credit is meant for bringing in a new payer, so the referral fails on its own terms, whoever the person behind the invited account is.
- **No innocent cases in the data:** the referrer in REF-00008 and REF-00028 also has two clean referrals, REF-00018 (mason.lee150018@brightforge.io) and REF-00038 (arthur.young150038@gmail.com). Both have their own Stripe customer and card, and both are approved. So the rule does not flag this referrer in general, only the referrals their own account paid for.
- **Not the surname:** REF-00008 shares the surname "anderson". That plays no part in the denial (rule 07).

## Required data check before denying

This signal comes from a join in the export, not straight from the payment. Before denying, confirm in Stripe that `stripe_invoice_id` (REF-00008: `in_1QxR7bT150008110008Kd8sV`) was charged to that customer. A bad join would otherwise deny an innocent user. If the invoice belongs to a different customer, treat the row as a data error and re-run it.

## Possible false positives

- **An admin paying for a teammate's separate workspace:** still not a new paying customer, so DENY stands. Appeal is open.
- **Export or join error:** handled by the data check above.

Details: [examples/REF-00008-and-REF-00028-stripe-customer.md](../examples/REF-00008-and-REF-00028-stripe-customer.md)
