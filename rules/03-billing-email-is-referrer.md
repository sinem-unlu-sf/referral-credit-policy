# Rule 03: Invited billing email is the referrer's email → HOLD

| | |
|---|---|
| **Matching attributes** | `referrer_email` = `invited_billing_email` |
| **Strength** | Supporting |
| **Decision** | **HOLD** (manual review) |
| **Implementation** | `src/signals/billingEmail.ts` |

## Reasoning

The invited workspace sends its invoices to the referrer's inbox. That is a strong hint that the referrer controls the account. But the payer is different: the card and Stripe customer differ. Money may have come from somewhere else, so this is not enough to deny automatically.

## Examples from the export

| Referral | Referrer | Invited email | Invited billing email | Card / Stripe customer |
|---|---|---|---|---|
| REF-00012 | liam.patel@gmail.com | liam.patel.alt150012@gmail.com | liam.patel@gmail.com | `Pm42ZsNe150012Cr` / `cus_Hb3Wn8150012Tq` (differ from the referrer's) |
| REF-00032 | liam.patel@gmail.com | liam.patel.office150032@outlook.com | liam.patel@gmail.com | `Pm42ZsNe150032Cr` / `cus_Hb3Wn8150032Tq` (differ from the referrer's) |
| REF-00020 | finn.cooper@outlook.com | finn.cooper.work150020@outlook.com | finn.cooper@outlook.com | Also matches the card and customer, so DENY |

Both REF-00012 and REF-00032 also have the weak alias pattern (rule 06). Both were confirmed as self-invites, and both are caught as **HOLD**, not auto-denied.

The same referrer's REF-00002 and REF-00022 (oliver.chen150002@lumenfinance.com, daniel.morris150022@graniteworks.co) have their own billing emails and are approved.

Details: [examples/REF-00012-and-REF-00032-billing-email.md](../examples/REF-00012-and-REF-00032-billing-email.md)

## Possible false positives

- An assistant, bookkeeper or consultant who handles billing for someone else's workspace.
- A parent or partner who receives the invoices for a family member.
- An agency that sets up a client's workspace and receives invoices until the hand-over.

## What the reviewer checks

Does the invited user log in and work in the workspace independently of the referrer? Is the card owner someone other than the referrer?
