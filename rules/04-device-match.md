# Rule 04: Same device ID → HOLD

| | |
|---|---|
| **Matching attributes** | `referrer_device_id` = `invited_device_id` |
| **Strength** | Supporting |
| **Decision** | **HOLD** (manual review). Never DENY on its own. |
| **Implementation** | `src/signals/device.ts` |

## Reasoning

Both accounts signed up from the same device. That fits one person with two accounts. It also fits a shared family computer, a school lab, or a colleague who set up a workspace at someone else's desk. This rule was set as HOLD before this analysis.

## Examples from the export

| Referral | Referrer | Invited | Shared device | IP | Card | Stripe customer |
|---|---|---|---|---|---|---|
| REF-00016 | jack.roberts@yahoo.com | jack.billing150016@gmail.com | `dvc_110006k2` | differ (73.118.46.16 / 174.46.118.46) | differ (`Xt93KpQa110006Wz` / `Pm42ZsNe150016Cr`) | differ |
| REF-00036 | jack.roberts@yahoo.com | j.roberts150036@proton.me | `dvc_110006k2` | differ (73.118.46.16 / 174.46.118.66) | differ (`Xt93KpQa110006Wz` / `Pm42ZsNe150036Cr`) | differ |
| REF-00020 | finn.cooper@outlook.com | finn.cooper.work150020@outlook.com | `dvc_110010k2` | same | same | same, so DENY |

REF-00016 shows why this stays a HOLD. It *was* later confirmed as a self-invite (`confirmed_self_invite = true`). But in the export the device is the **only** overlap: different IP, card, Stripe customer and billing email. Nothing in the data separates it from a shared family laptop. A human reviewer confirmed it, and that is the correct path. Auto-denying it would mean auto-denying every shared device.

The same referrer's REF-00006 and REF-00026 (isaac.flores150006@proton.me, freya.walker150026@hotmail.com) use their own devices and are approved.

Details: [examples/REF-00016-and-REF-00036-device.md](../examples/REF-00016-and-REF-00036-device.md)

## Possible false positives

Family computers, school and library machines, workplace kiosks, a colleague's laptop used during onboarding, and refurbished devices.

## What the reviewer checks

Do the accounts ever log in from separate devices? Are both active at the same time? Do they log in from different places?
