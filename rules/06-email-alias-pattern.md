# Rule 06: Invited email extends the referrer's email name → no effect (weak)

| | |
|---|---|
| **Matching attributes** | The name part of `invited_email` (trailing digits removed) starts with the referrer's full name part plus `.` |
| **Strength** | Weak |
| **Decision** | None on its own. Shown to reviewers. |
| **Implementation** | `src/signals/emailAlias.ts` |

## Reasoning

`liam.patel` → `liam.patel.alt…` looks like a second address. But it is still just a string: namesakes exist, and a company may use the same naming scheme for everyone. In this export the pattern never shows up without a stronger signal. It adds context for reviewers and does not decide anything.

## Examples from the export

| Referral | Referrer | Invited | Deciding signal |
|---|---|---|---|
| REF-00012 | liam.patel@gmail.com | liam.patel.alt150012@gmail.com | Billing email (HOLD) |
| REF-00032 | liam.patel@gmail.com | liam.patel.office150032@outlook.com | Billing email (HOLD) |
| REF-00024 | noah.turner@marinestudio.co | noah.turner.alt150024@marinestudio.co | Card fingerprint (DENY) |
| REF-00028 | leo.anderson@brightforge.io | leo.anderson.new150028@gmail.com | Stripe customer (DENY) |
| REF-00020 | finn.cooper@outlook.com | finn.cooper.work150020@outlook.com | Card + Stripe customer (DENY) |

## Possible false positives

Two people with the same name. Shared conventions such as `firstname.lastname.team@`.
