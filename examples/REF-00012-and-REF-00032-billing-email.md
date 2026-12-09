# REF-00012 and REF-00032: invoices go to the referrer's inbox → HOLD

Referrer `U-110002` (liam.patel@gmail.com).

| Field | Referrer | REF-00012 invited | REF-00032 invited |
|---|---|---|---|
| Email | liam.patel@gmail.com | liam.patel.alt150012@gmail.com | liam.patel.office150032@outlook.com |
| **Billing email** | — | **liam.patel@gmail.com** | **liam.patel@gmail.com** |
| Card fingerprint | `Xt93KpQa110002Wz` | `Pm42ZsNe150012Cr` | `Pm42ZsNe150032Cr` |
| Stripe customer | `cus_RfQ8mZ110002Lp` | `cus_Hb3Wn8150012Tq` | `cus_Hb3Wn8150032Tq` |
| Device | `dvc_110002k2` | `dvc_150012m7` | `dvc_150032m7` |
| Signup IP | 73.118.46.12 | 174.46.118.42 | 174.46.118.62 |
| First payment | — | $12.00 Plus, 1 seat, 2026-10-02 | $24.00 Business, 1 seat, 2026-10-22 |
| Credit paid | — | $10.00 on 2026-10-29 | $20.00 on 2026-10-28 |
| confirmed_self_invite | — | true | true |
| **Decision** | | **HOLD** | **HOLD** |

## Reading the evidence

- **Supporting:** the invoices for the invited workspaces are sent to the referrer.
- **Weak:** both invited emails extend the referrer's email name (`.alt`, `.office`).
- **Absent:** no shared card, Stripe customer, device or IP. The payer is a separate billing account.

Taken together, this suggests one person, and both records were in fact confirmed. But the evidence is about who *controls* the account, not who *paid*. A bookkeeper or a parent handling someone else's billing would look the same. A human makes the final call, which is why this is HOLD.

Also from this referrer: REF-00002 and REF-00022 are approved.
