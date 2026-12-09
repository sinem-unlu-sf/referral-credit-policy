# REF-00016 and REF-00036: same device, nothing else → HOLD

Referrer `U-110006` (jack.roberts@yahoo.com).

| Field | Referrer | REF-00016 invited | REF-00036 invited | REF-00026 invited (control) |
|---|---|---|---|---|
| Email | jack.roberts@yahoo.com | jack.billing150016@gmail.com | j.roberts150036@proton.me | freya.walker150026@hotmail.com |
| **Device** | `dvc_110006k2` | **`dvc_110006k2`** | **`dvc_110006k2`** | `dvc_150026m7` |
| Signup IP | 73.118.46.16 | 174.46.118.46 | 174.46.118.66 | 174.46.118.56 |
| Card fingerprint | `Xt93KpQa110006Wz` | `Pm42ZsNe150016Cr` | `Pm42ZsNe150036Cr` | `Pm42ZsNe150026Cr` |
| Stripe customer | `cus_RfQ8mZ110006Lp` | `cus_Hb3Wn8150016Tq` | `cus_Hb3Wn8150036Tq` | `cus_Hb3Wn8150026Tq` |
| Billing email | — | jack.billing150016@gmail.com | j.roberts150036@proton.me | freya.walker150026@hotmail.com |
| First payment | — | $12.00 Plus, 1 seat, 2026-10-06 | $24.00 Plus, 2 seats, 2026-09-22 | $24.00 Business, 1 seat, 2026-10-16 |
| Credit paid | — | $10.00 on 2026-10-26 | $10.00 on 2026-10-25 | $20.00 on 2026-10-29 |
| confirmed_self_invite | — | true | true | false |
| **Decision** | | **HOLD** | **HOLD** | **APPROVE** |

## Why REF-00016 is not auto-denied although it was confirmed

The device ID is the **only** overlap in the data. The IP, card, Stripe customer and billing email all differ. A shared family laptop or a school computer would produce exactly this row.

The confirmation came from a human investigation. That is the process HOLD exists for. A rule that denied REF-00016 automatically would deny every user who signed up on a borrowed device.

- **Supporting:** shared device.
- **Not evidence:** in REF-00036 the surname "roberts" is shared. "jack.billing" in REF-00016 suggests the same first name, but rule 06 does not match it, because it doesn't extend the referrer's full email name.
