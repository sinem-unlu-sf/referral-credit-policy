# Rule 08: Same company email domain → not evidence (APPROVE)

| | |
|---|---|
| **Matching attributes** | Referrer email domain = `invited_email_domain`, excluding public providers (gmail.com, outlook.com, yahoo.com, icloud.com, hotmail.com, proton.me, …) |
| **Strength** | Informational |
| **Decision** | None. These referrals are approved unless another rule applies. |
| **Implementation** | `src/signals/companyDomain.ts` |

## Reasoning

Bringing colleagues onto the product is exactly what referral credit rewards. Treating a shared company domain as suspicious would penalise the best referrals.

## Examples from the export

Ten records share a company domain. Nine of them are approved:

| Referral | Referrer | Invited | Decision |
|---|---|---|---|
| REF-00003 | ava.morgan@cedarfield.io | harper.reed150003@cedarfield.io | APPROVE |
| REF-00007 | mia.bennett@meridianhealth.org | lily.hughes150007@meridianhealth.org | APPROVE |
| REF-00015 | ella.kim@northstaranalytics.com | owen.miller150015@northstaranalytics.com | APPROVE |
| REF-00018 | leo.anderson@brightforge.io | mason.lee150018@brightforge.io | APPROVE |
| REF-00021 | emma.wright@oakmontdesign.com | elise.romero150021@oakmontdesign.com | APPROVE |
| REF-00027 | mia.bennett@meridianhealth.org | george.evans150027@meridianhealth.org | APPROVE |
| REF-00031 | emma.wright@oakmontdesign.com | priya.desai150031@oakmontdesign.com | APPROVE |
| REF-00034 | noah.turner@marinestudio.co | felix.moore150034@marinestudio.co | APPROVE |
| REF-00039 | zoe.carter@westhavenmedia.com | piper.davis150039@westhavenmedia.com | APPROVE |
| REF-00024 | noah.turner@marinestudio.co | noah.turner.alt150024@marinestudio.co | DENY, because of the card fingerprint, not the domain |

REF-00034 and REF-00024 come from the same referrer and the same domain. One is approved and one denied, and the only difference that matters is the card.
