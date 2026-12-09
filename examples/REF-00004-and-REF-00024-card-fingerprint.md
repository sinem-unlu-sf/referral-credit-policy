# REF-00004 and REF-00024: same card on both sides → DENY

Both referrals come from referrer `U-110004` (noah.turner@marinestudio.co). Their first invoices were paid with that referrer's own card.

| Field | Referrer `U-110004` | REF-00004 invited | REF-00024 invited | REF-00034 invited (control) |
|---|---|---|---|---|
| Email | noah.turner@marinestudio.co | caleb.turner150004@gmail.com | noah.turner.alt150024@marinestudio.co | felix.moore150034@marinestudio.co |
| **Card fingerprint** | `Xt93KpQa110004Wz` | **`Xt93KpQa110004Wz`** | **`Xt93KpQa110004Wz`** | `Pm42ZsNe150034Cr` |
| Stripe customer | `cus_RfQ8mZ110004Lp` | `cus_Hb3Wn8150004Tq` | `cus_Hb3Wn8150024Tq` | `cus_Hb3Wn8150034Tq` |
| Device | `dvc_110004k2` | `dvc_150004m7` | `dvc_150024m7` | `dvc_150034m7` |
| Signup IP | 73.118.46.14 | 174.46.118.34 | 174.46.118.54 | 174.46.118.64 |
| Billing email | — | caleb.turner150004@gmail.com | noah.turner.alt150024@marinestudio.co | felix.moore150034@marinestudio.co |
| First payment | — | $12.00 Plus, 1 seat, 2026-09-24 | $12.00 Plus, 1 seat, 2026-10-14 | $96.00 Business, 4 seats, 2026-10-24 |
| Credit paid | — | $10.00 on 2026-10-28 | $10.00 on 2026-10-27 | $20.00 on 2026-10-30 |
| confirmed_self_invite | — | true | true | false |
| **Decision** | | **DENY** | **DENY** | **APPROVE** |

## Reading the evidence

- **Strong:** the card fingerprint `Xt93KpQa110004Wz` is the referrer's card, and it paid both invoices.
- **Weak:** in REF-00024, `noah.turner.alt…` extends the referrer's own email name (rule 06).
- **Not evidence:**
  - In REF-00004 the surname "turner" is shared. Caleb Turner could be a real relative (rule 07).
  - REF-00024 shares the company domain marinestudio.co (rule 08).

The control, REF-00034, has the same referrer and the same company domain, and is approved. The only difference that matters is the card.

Also from this referrer: REF-00014 (aria.singh150014@gmail.com) is approved.
