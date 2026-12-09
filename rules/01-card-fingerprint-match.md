# Rule 01: Same card fingerprint → DENY

| | |
|---|---|
| **Matching attributes** | `referrer_card_fingerprint` = `invited_card_fingerprint` |
| **Strength** | Strong |
| **Decision** | **DENY** (automatic) |
| **Implementation** | `src/signals/cardFingerprint.ts` |

## Reasoning

A card fingerprint identifies one physical card, whatever name or email is on the account. If the invited workspace's first invoice was paid with the referrer's card, the referrer paid for their own "new customer". This is the clearest sign of a self-generated referral, and it was set as DENY before this analysis.

## Examples from the export

| Referral | Referrer | Invited | Shared fingerprint | Everything else |
|---|---|---|---|---|
| REF-00004 | noah.turner@marinestudio.co | caleb.turner150004@gmail.com | `Xt93KpQa110004Wz` | Stripe customer, device, IP and billing email all differ |
| REF-00024 | noah.turner@marinestudio.co | noah.turner.alt150024@marinestudio.co | `Xt93KpQa110004Wz` | Stripe customer, device and IP differ |
| REF-00020 | finn.cooper@outlook.com | finn.cooper.work150020@outlook.com | `Xt93KpQa110010Wz` | Also matches Stripe customer, device, IP and billing email |

REF-00004 and REF-00024 show that the **card** is the deciding evidence:

- In REF-00004 the only other link is the shared surname "turner", which rule 07 ignores.
- In REF-00024 the invited email uses the referrer's own name, which rule 06 treats as weak.
- The same referrer's REF-00034 (felix.moore150034@marinestudio.co, same company, different card) is **approved**.

Details: [examples/REF-00004-and-REF-00024-card-fingerprint.md](../examples/REF-00004-and-REF-00024-card-fingerprint.md)

## Possible false positives

- **Shared company card:** two colleagues whose workspaces are both paid with the company card. No new payer entered, so credit is still not earned. The user can appeal, and a reviewer can see from the Stripe records which entity owns the card.
- **Family card:** a parent paying for a child's workspace. Same reasoning as above.

Neither case is a new paying customer, which is what referral credit rewards. That is why the rule stays automatic.
