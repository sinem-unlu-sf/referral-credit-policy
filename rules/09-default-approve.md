# Rule 09: Default → APPROVE

| | |
|---|---|
| **Matching attributes** | None of rules 01–04 apply |
| **Decision** | **APPROVE** |
| **Implementation** | `src/classify.ts` |

## Reasoning

If no payment overlap (rules 01–02) and no account-control overlap (rules 03–04) is found, there is no meaningful evidence of self-referral. Weak and informational signals may be present and are listed in the report for context.

## Examples from the export

31 of the 40 records are approved. Every one of them has `confirmed_self_invite = false`. Some examples:

| Referral | Referrer | Invited | Note |
|---|---|---|---|
| REF-00001 | emma.wright@oakmontdesign.com | nora.bennett150001@gmail.com | No overlap at all |
| REF-00014 | noah.turner@marinestudio.co | aria.singh150014@gmail.com | Same referrer as the denied REF-00004 / REF-00024 |
| REF-00038 | leo.anderson@brightforge.io | arthur.young150038@gmail.com | Same referrer as REF-00008 / REF-00028 (held pending Stripe verification) |
| REF-00026 | jack.roberts@yahoo.com | freya.walker150026@hotmail.com | Same referrer as the held REF-00016 / REF-00036 |

Decisions apply to **each referral**, not to the referrer. A referrer with a denied referral keeps credit for their legitimate ones.

The full list is in [examples/classification-report.md](../examples/classification-report.md).
