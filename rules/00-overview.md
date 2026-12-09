# Rule overview: evidence tiers and how they become decisions

Each rule checks one relationship between the referrer and the invited account. A rule's **strength** decides what it can do:

| Strength | Meaning | Effect on its own |
|---|---|---|
| **Strong** | The same payer is on both sides. The referral did not bring in a new paying customer. | **DENY** (automatic). If the signal has a verification step, **HOLD** until that check passes. |
| **Supporting** | Real overlap that often has an innocent explanation | **HOLD** (manual review) |
| **Weak** | A pattern worth showing a reviewer | None. Shown in the report only. |
| **Informational** | Explicitly *not* evidence of self-referral | None. Shown in the report only. |

Decision order (`src/classify.ts`):

1. Any strong signal that is confirmed → **DENY**
2. Otherwise, any strong signal still pending verification, or any supporting signal → **HOLD**
3. Otherwise → **APPROVE**

Some signals come from a join in the export rather than from the payment itself. These carry a **verification** step (`Signal.verification`). The outcome of a check is read from `data/verifications.json`:

- **Confirmed:** the signal counts in full.
- **Pending:** the signal can hold a referral but not deny it. The report lists the check to do.
- **Refuted:** the outside source contradicts the export. The signal is ignored and reported as a data issue.

Today only rule 02 has a verification step.

Weak and informational signals never change a decision, whether alone or combined. Combining them would make names and shared networks into evidence through the back door.

The `confirmed_self_invite` column is **never** an input. It is used only in tests, to check that the rules agree with past investigations.

| # | Rule | Fields compared | Strength | Decision alone |
|---|---|---|---|---|
| 01 | [Same card fingerprint](01-card-fingerprint-match.md) | `referrer_card_fingerprint` = `invited_card_fingerprint` | Strong | DENY |
| 02 | [Same Stripe customer ID](02-stripe-customer-match.md) | `referrer_stripe_customer_id` = `invited_stripe_customer_id` | Strong, verified | DENY once verified, HOLD until then |
| 03 | [Billing email is the referrer's](03-billing-email-is-referrer.md) | `referrer_email` = `invited_billing_email` | Supporting | HOLD |
| 04 | [Same device ID](04-device-match.md) | `referrer_device_id` = `invited_device_id` | Supporting | HOLD |
| 05 | [Same signup IP](05-signup-ip-match.md) | `referrer_signup_ip` = `invited_signup_ip` | Weak | — |
| 06 | [Email alias pattern](06-email-alias-pattern.md) | invited email name starts with referrer email name + `.` | Weak | — |
| 07 | [Shared last name](07-shared-last-name.md) | surname part of both emails | Informational | — |
| 08 | [Same company domain](08-same-company-domain.md) | non-public email domain | Informational | — |
| 09 | [Default approve](09-default-approve.md) | none of 01–04 | — | APPROVE |

## Fields checked and not used as rules

| Fields | Finding in this export | Why there is no rule |
|---|---|---|
| `referrer_user_id` vs `invited_user_id`, `referrer_workspace_id` vs `invited_workspace_id` | Never equal | No example to base a rule on. An equal user ID would mean the same account, and the system should block that before it ever reaches credit. |
| `invite_sent_at` → `workspace_created_at` → `first_invoice_paid_at` → `credited_at` | In order for all 40 records | No timing anomaly to explain. |
| `plan`, `seat_count`, `first_payment_amount`, `credit_amount` | Payment = seats × $12 (Plus) or $24 (Business). Credit = $10 (Plus) or $20 (Business), on every row. | Consistent across the export. Nothing points at abuse. |
| Referrals per referrer | Each of the 10 referrers has exactly 4 referrals | Volume alone says nothing here. Every referrer has at least one approved referral. |
| `credit_status` | `credited` on all 40 | Credit has already been paid, so DENY and HOLD are after-the-fact actions (see README). |
