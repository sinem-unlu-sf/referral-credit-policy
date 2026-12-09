# Rule 02: Same Stripe customer ID → DENY once verified

| | |
|---|---|
| **Matching attributes** | `referrer_stripe_customer_id` = `invited_stripe_customer_id` |
| **Strength** | Strong |
| **Decision** | **HOLD** until the invoice is verified in Stripe, then **DENY** (see below) |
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

## Verification before denying (enforced in code)

This signal comes from a join in the export, not straight from the payment. A bad join would deny an innocent user. The classifier therefore does not deny on this signal until the invoice has been checked in Stripe.

| Verification state | Source | Decision on this signal |
|---|---|---|
| **Pending:** invoice not in `data/verifications.json` | default | **HOLD**, listing the check, e.g. `in_1QxR7bT150008110008Kd8sV → cus_RfQ8mZ110008Lp` |
| **Confirmed:** invoice was charged to the referrer's customer | entry in `data/verifications.json` | **DENY** |
| **Refuted:** invoice was charged to a different customer | entry in `data/verifications.json` | Signal ignored and reported as a data issue. Other rules still apply. |

To record a check, look up the invoice in Stripe and add it to `data/verifications.json` under `invoiceCustomers` (invoice ID → customer ID). Then run `npm run report`. Only add entries that were actually looked up.

**Current state:** no invoices have been verified yet. REF-00008 and REF-00028 are therefore **HOLD**, each with one pending check.

REF-00020 is denied anyway: its shared card (rule 01) needs no verification, so its own Stripe check does not affect the outcome.

## Possible false positives

- **An admin paying for a teammate's separate workspace:** still not a new paying customer, so DENY stands. Appeal is open.
- **Export or join error:** handled by the verification step above.

Details: [examples/REF-00008-and-REF-00028-stripe-customer.md](../examples/REF-00008-and-REF-00028-stripe-customer.md)
