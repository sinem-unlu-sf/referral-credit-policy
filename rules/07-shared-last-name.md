# Rule 07: Shared last name → not evidence

| | |
|---|---|
| **Matching attributes** | Second dot-separated token of both email names (e.g. `noah.turner` / `caleb.turner150004`) |
| **Strength** | Informational. **Not** evidence of self-referral. |
| **Decision** | None |
| **Implementation** | `src/signals/lastName.ts` |

## Reasoning

Inviting a sibling, partner or parent is a legitimate referral. Unrelated people also share common surnames. The policy states explicitly that a name match alone is not evidence.

## Examples from the export

| Referral | Referrer | Invited | Decision | Decided by |
|---|---|---|---|---|
| REF-00004 | noah.turner@marinestudio.co | caleb.turner150004@gmail.com | DENY | Card fingerprint `Xt93KpQa110004Wz`, not the surname |
| REF-00008 | leo.anderson@brightforge.io | ethan.anderson150008@outlook.com | HOLD (DENY once verified) | Stripe customer `cus_RfQ8mZ110008Lp`, not the surname |
| REF-00036 | jack.roberts@yahoo.com | j.roberts150036@proton.me | HOLD | Device `dvc_110006k2`, not the surname |

REF-00004 and REF-00008 are the cases where a surname-based rule would *look* right. The tests confirm that removing the payment overlap from either record makes it **APPROVE**. Caleb Turner and Ethan Anderson could be real relatives. The payment data is what shows the referral was self-funded.
