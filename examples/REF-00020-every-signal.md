# REF-00020: every overlap at once → DENY

| Field | Referrer `U-110010` | Invited `U-150020` | Match |
|---|---|---|---|
| Email | finn.cooper@outlook.com | finn.cooper.work150020@outlook.com | Alias pattern (weak) |
| Billing email | — | finn.cooper@outlook.com | = referrer email (supporting) |
| Card fingerprint | `Xt93KpQa110010Wz` | `Xt93KpQa110010Wz` | **Strong** |
| Stripe customer | `cus_RfQ8mZ110010Lp` | `cus_RfQ8mZ110010Lp` | **Strong** |
| Device | `dvc_110010k2` | `dvc_110010k2` | Supporting |
| Signup IP | 73.118.46.20 | 73.118.46.20 | Weak |
| Workspace | `WS-210010` | `WS-250020` | different |
| First payment | — | $24.00 Business, 1 seat, 2026-10-10 | |
| Credit paid | — | $20.00 on 2026-10-30 | |
| confirmed_self_invite | — | true | |

**Decision: DENY**, on the shared card, which needs no verification. The shared Stripe customer is also strong, but it is still pending verification, so it does not decide here. This record is the reference for what a clear self-referral looks like. Every other flagged record overlaps on a subset of these fields.

It is also the **only** record with a matching signup IP, so the export gives no basis for treating IP as more than weak.
