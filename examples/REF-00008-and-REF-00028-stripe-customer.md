# REF-00008 and REF-00028: invited workspace billed to the referrer's Stripe customer → HOLD until verified, then DENY

Referrer `U-110008` (leo.anderson@brightforge.io) has four referrals. Two were billed to the referrer's own Stripe customer, using a **different card** each time.

| Field | Referrer `U-110008` | REF-00008 invited | REF-00028 invited | REF-00018 invited (control) |
|---|---|---|---|---|
| Email | leo.anderson@brightforge.io | ethan.anderson150008@outlook.com | leo.anderson.new150028@gmail.com | mason.lee150018@brightforge.io |
| **Stripe customer** | `cus_RfQ8mZ110008Lp` | **`cus_RfQ8mZ110008Lp`** | **`cus_RfQ8mZ110008Lp`** | `cus_Hb3Wn8150018Tq` |
| Card fingerprint | `Xt93KpQa110008Wz` | `Pm42ZsNe150008Cr` | `Pm42ZsNe150028Cr` | `Pm42ZsNe150018Cr` |
| Device | `dvc_110008k2` | `dvc_150008m7` | `dvc_150028m7` | `dvc_150018m7` |
| Signup IP | 73.118.46.18 | 174.46.118.38 | 174.46.118.58 | 174.46.118.48 |
| Stripe invoice | — | `in_1QxR7bT150008110008Kd8sV` | `in_1QxR7bT150028110008Kd8sV` | `in_1QxR7bT150018110008Kd8sV` |
| First payment | — | $24.00 Business, 1 seat, 2026-09-28 | $12.00 Plus, 1 seat, 2026-10-18 | $24.00 Plus, 2 seats, 2026-10-08 |
| Credit paid | — | $20.00 on 2026-10-25 | $10.00 on 2026-10-31 | $10.00 on 2026-10-28 |
| confirmed_self_invite | — | true | true | false |
| **Decision** | | **HOLD** (pending check) | **HOLD** (pending check) | **APPROVE** |

## Why this is DENY even though the cards differ

A Stripe customer is one billing account, and it can hold several cards. Both invoices were charged to `cus_RfQ8mZ110008Lp`, the referrer's account. The card rule alone would have approved both referrals. The customer ID shows that no new paying customer joined.

- **Strong:** the Stripe customer is shared.
- **Weak:** in REF-00028, `leo.anderson.new…` extends the referrer's email name.
- **Not evidence:** in REF-00008 the surname "anderson" is shared.

**Why HOLD for now:** the customer ID comes from a join in the export. The classifier holds both referrals until each invoice is confirmed in Stripe to belong to `cus_RfQ8mZ110008Lp`. The report lists the pending checks:

- `in_1QxR7bT150008110008Kd8sV → cus_RfQ8mZ110008Lp`
- `in_1QxR7bT150028110008Kd8sV → cus_RfQ8mZ110008Lp`

Recording a confirmed lookup in `data/verifications.json` turns that referral into **DENY**. If Stripe shows a different customer, the signal is reported as a data error and ignored (see rule 02).

Also from this referrer: REF-00038 (arthur.young150038@gmail.com) is approved.
