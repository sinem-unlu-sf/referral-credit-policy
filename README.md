# Referral credit policy

This repo defines when a referrer gets credit for a referral, based on the August–October 2026 referral credit export (40 referrals, 28 columns). Every referral gets one of three outcomes:

- **DENY:** strong evidence that the referral was self-generated. Automatic, once any verification the signal needs has passed.
- **HOLD:** suspicious overlap with plausible innocent explanations. A human decides.
- **APPROVE:** no meaningful evidence of self-referral.

Every rule cites real records from [`data/`](data/). A test checks that every ID and value quoted in the docs exists in the CSV. The TypeScript classifier in [`src/`](src/) applies the same rules and explains each decision.

## Goal

Catch referrers who earn credit by inviting themselves, without penalising people who invite colleagues, family or friends. The guiding questions:

1. **Did a new paying customer actually arrive?** If the referrer's own card or billing account paid, no new customer arrived, so credit is denied.
2. **Does the referrer seem to control the invited account?** Shared device, or invoices sent to the referrer: a human looks at it before credit is paid.
3. **Everything else is not evidence.** This covers names, company domains, shared networks and look-alike emails. These are shown to reviewers but never change a decision.

## Policy

| Rule | Fields compared | Strength | Decision | Records in this export |
|---|---|---|---|---|
| [01 Same card fingerprint](rules/01-card-fingerprint-match.md) | `referrer_card_fingerprint` = `invited_card_fingerprint` | Strong | **DENY** | REF-00004, REF-00024, REF-00020 |
| [02 Same Stripe customer ID](rules/02-stripe-customer-match.md) | `referrer_stripe_customer_id` = `invited_stripe_customer_id` | Strong, verified | **HOLD** until the invoice is verified, then **DENY** | REF-00008, REF-00028, REF-00020 |
| [03 Billing email is the referrer's](rules/03-billing-email-is-referrer.md) | `referrer_email` = `invited_billing_email` | Supporting | **HOLD** | REF-00012, REF-00032 (REF-00020) |
| [04 Same device ID](rules/04-device-match.md) | `referrer_device_id` = `invited_device_id` | Supporting | **HOLD** | REF-00016, REF-00036 (REF-00020) |
| [05 Same signup IP](rules/05-signup-ip-match.md) | `referrer_signup_ip` = `invited_signup_ip` | Weak | no effect | REF-00020 only |
| [06 Email alias pattern](rules/06-email-alias-pattern.md) | invited email name extends the referrer's | Weak | no effect | REF-00012, REF-00020, REF-00024, REF-00028, REF-00032 |
| [07 Shared last name](rules/07-shared-last-name.md) | surname in both emails | Not evidence | no effect | REF-00004, REF-00008, REF-00036 (and others) |
| [08 Same company domain](rules/08-same-company-domain.md) | non-public email domain | Not evidence | no effect | REF-00003, REF-00034 and 8 more |
| [09 Default](rules/09-default-approve.md) | none of 01–04 | — | **APPROVE** | 31 records |

Order of evaluation:

1. Any confirmed strong signal → DENY.
2. Otherwise, any strong signal still pending verification, or any supporting signal → HOLD.
3. Otherwise → APPROVE.

A signal that depends on a join rather than on the payment itself (today only rule 02) carries a verification step. It cannot deny until the check is recorded in `data/verifications.json`. See [rules/00-overview.md](rules/00-overview.md), including the fields that were checked and produced no rule.

### Stripe customer ID: the recommendation

Stripe customer ID matches are **strong** evidence, at the same level as the card rule. In REF-00008 and REF-00028, the invited workspace was billed to the referrer's own Stripe customer `cus_RfQ8mZ110008Lp`, while the **card fingerprints differ** (`Pm42ZsNe150008Cr`, `Pm42ZsNe150028Cr` vs the referrer's `Xt93KpQa110008Wz`). The card rule misses these entirely.

A shared billing account means no new paying customer exists, whoever uses the workspace. The same referrer's other two referrals (REF-00018, REF-00038) have their own billing and are approved.

Unlike the card, the customer ID comes from a join in the export, and a bad join would deny an innocent user. So the classifier enforces a check:

- **Not yet verified:** the referral is held, and the report names the exact invoice → customer lookup to do.
- **Verified in Stripe:** the result is DENY.
- **Stripe shows another customer:** the signal is reported as a data error and ignored.

No invoices have been verified yet, so REF-00008 and REF-00028 are currently HOLD. [Full reasoning](rules/02-stripe-customer-match.md).

## Results on the export

| Decision | Count | Referrals | Credit already paid |
|---|---|---|---|
| DENY | 3 | REF-00004, REF-00020, REF-00024 | $40.00 |
| HOLD | 6 | REF-00008, REF-00028 (pending Stripe verification); REF-00012, REF-00016, REF-00032, REF-00036 | $80.00 |
| APPROVE | 31 | all others | — |

How this compares with the `confirmed_self_invite` labels (never used as an input):

- All 9 confirmed self-invites are DENY or HOLD.
- All 31 unconfirmed referrals are APPROVE.
- **No legitimate referral is denied or held.**

Two confirmed self-invites (REF-00016, REF-00036) are only HOLD. Their only overlap in the data is a shared device. Denying them automatically would also deny every family or school that shares a computer. Their confirmations came from human review, which is what HOLD is for.

Decisions apply to each referral, not to the referrer. Every referrer with a denied or held referral also has approved ones, for example REF-00034, REF-00018 and REF-00026.

Once the two invoices are verified in Stripe, REF-00008 and REF-00028 become DENY ($30.00 more). Per-record detail, including pending checks: [examples/classification-report.md](examples/classification-report.md). Worked cases: [examples/](examples/).

### All 40 referrals were already credited

Every row has `credit_status = credited`, so the policy applies after the fact here:

- **DENY:** reverse the credit, following finance's clawback process. The user can appeal.
- **HOLD:** freeze the credit until a reviewer decides.
- **APPROVE:** no action.

In future, run the classifier between `first_invoice_paid_at` and `credited_at`, before any credit is paid.

## Evidence strength

| Tier | Signals | Why |
|---|---|---|
| Strong | Card fingerprint, Stripe customer | The same payer is on both sides, so no new paying customer exists |
| Supporting | Billing email = referrer, device ID | Suggests control of the account, but innocent shared use is common |
| Weak | Signup IP, email alias pattern | Shared networks and namesakes are everywhere |
| Not evidence | Last name, company domain | Inviting family and colleagues is the purpose of referrals |

## Repository layout

```
data/       Source export (CSV), see "Data handling" below
            verifications.json: Stripe lookups that confirm or refute join-based signals
rules/      One document per rule: fields, decision, reasoning, real examples, false positives
examples/   Worked cases with exact values, plus the generated per-record report
src/
  types.ts        Record, Signal, Evidence, Decision types
  csv.ts          CSV loader (checks column counts)
  signals/        One file per signal; index.ts is the registry
  classify.ts     Strength + verification → decision; the only place decisions are made
  verifications.ts  Loads and validates data/verifications.json
  report.ts       Markdown report
  cli.ts          Command-line entry point
test/       Dataset expectations, single-signal checks, docs audit
```

## Usage

```bash
npm install
npm test          # build + run all tests (decisions, signals, docs audit)
npm run classify  # print a decision and reason for every referral
npm run report    # regenerate examples/classification-report.md

# use a different verifications file
npm run build && node dist/src/cli.js data/referral-credit-export-2026-08-to-10.csv --verifications path/to/verifications.json
```

## Adding a signal

1. Create `src/signals/<name>.ts` that exports a `Signal` with an `id`, a `strength` and a `detect(record)` function. `detect` returns the matching field pairs and values.
2. Add it to `src/signals/index.ts`.
3. Write `rules/NN-<name>.md` with real examples from the data. The docs audit test fails if the doc quotes values that aren't in the CSV, or if a signal has no rule doc.
4. Choose the strength from the evidence, not from intuition. Anything below `supporting` cannot change a decision.
5. If the signal comes from a join or another source that can be wrong, give it a `verification` step. Until the check is confirmed, it can hold a referral but not deny it.

## Data handling

The CSV holds referral records with emails, IP addresses, device IDs, Stripe customer IDs and card fingerprints. It is committed so that every decision can be traced back to its source row. For that reason this repository is **private**. Do not make it public with the data inside. Remove or anonymise `data/` first, and update the docs that quote it.
