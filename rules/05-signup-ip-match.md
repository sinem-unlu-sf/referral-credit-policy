# Rule 05: Same signup IP → no effect (weak)

| | |
|---|---|
| **Matching attributes** | `referrer_signup_ip` = `invited_signup_ip` |
| **Strength** | Weak |
| **Decision** | None on its own. Shown to reviewers. |
| **Implementation** | `src/signals/signupIp.ts` |

## Reasoning

One public IP is shared by everyone behind an office, campus, café or home router, and mobile carriers reuse IPs across many users. Colleagues who sign up from the same office are the referrals the programme wants, so an IP match cannot be held against them.

## Example from the export

Only one record has a matching signup IP:

| Referral | Referrer IP | Invited IP | Other matches |
|---|---|---|---|
| REF-00020 | 73.118.46.20 | 73.118.46.20 | Card, Stripe customer, device, billing email |

There is no example of an IP match on its own. In REF-00020 it only adds to a referral that the card and Stripe rules already deny. Nothing in the data justifies raising IP above weak.

## Possible false positives

Shared office or school networks, households, VPNs, mobile carrier IP sharing.
