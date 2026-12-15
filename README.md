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

## Credit decisions (`decide`)

`src/decision.ts` turns the rules above into one stored answer per referral. Each result has these fields:

| Field | Content |
|---|---|
| `referral_id` | From the export |
| `decision` | `APPROVE`, `DENY` or `HOLD` (three separate outcomes) |
| `reason_code` | The winning reason (see the priority list below) |
| `matched_signals` | **Every** signal that matched, including weak and informational ones and those that did not decide. Each entry has its strength, verification status, the exact matching values, and `decisive: true` on the winner. |
| `explanation` | One sentence, plus `Also matched: …` for other reason codes that lost on priority |
| `evaluated_at` | ISO timestamp, the same for every row in one run |

### Reason codes, in priority order

When several signals match, the first code in this list wins.

| # | `reason_code` | Decision | When |
|---|---|---|---|
| 1 | `CARD_FINGERPRINT_MATCH` | DENY | `referrer_card_fingerprint` = `invited_card_fingerprint` |
| 2 | `STRIPE_CUSTOMER_MATCH` | DENY | Stripe customer IDs match **and** the invoice is confirmed in `data/verifications.json` |
| 3 | `STRIPE_CUSTOMER_UNVERIFIED` | HOLD | Stripe customer IDs match, not yet confirmed in Stripe |
| 4 | `BILLING_EMAIL_IS_REFERRER` | HOLD | `invited_billing_email` = `referrer_email` |
| 5 | `DEVICE_MATCH` | HOLD | `referrer_device_id` = `invited_device_id` |
| 6 | `NO_QUALIFYING_PAYMENT` | HOLD | `stripe_invoice_id` or `first_invoice_paid_at` is empty, so there is no new paying customer yet |
| 7 | `NO_MATCH` | APPROVE | None of the above |

Some cases need a note:

- **`NO_QUALIFYING_PAYMENT`** was added to the requested list. Credit requires a paid first invoice. A referral without one is not suspicious, but it hasn't earned credit yet, so it is held. Any self-referral code outranks it. No record in this export is missing payment evidence.
- **Informational signals** (signup IP, email alias, shared surname, company domain) are stored in `matched_signals`, but they never set a reason code.
- **Empty values** never count as a match: both sides must be present and equal, ignoring case and surrounding spaces.
- **A refuted Stripe match**, where Stripe shows a different customer, is ignored for the decision and noted as a data issue in `explanation`.

### Example: REF-00020

REF-00020 matches card, Stripe customer, billing email, device, IP, email alias and surname.

- The reason is `CARD_FINGERPRINT_MATCH` (DENY), and only the card signal is `decisive`.
- All seven matched signals are stored.
- The explanation adds `Also matched: STRIPE_CUSTOMER_UNVERIFIED, BILLING_EMAIL_IS_REFERRER, DEVICE_MATCH`.

## Supabase storage

### Schema

Migration: [`supabase/migrations/20261209000000_create_referral_credit_decisions.sql`](supabase/migrations/20261209000000_create_referral_credit_decisions.sql)

| Column | Type | Notes |
|---|---|---|
| `referral_id` | `text` | **Primary key**: one decision per referral |
| `decision` | `text` | Check: `APPROVE`, `DENY` or `HOLD` |
| `reason_code` | `text` | Check: the 7 codes above. A second check ties each code to its decision. |
| `matched_signals` | `jsonb` | Array of matched signals (see above) |
| `explanation` | `text` | |
| `evaluated_at` | `timestamptz` | When the decision was computed |
| `created_at` / `updated_at` | `timestamptz` | `updated_at` is set by a trigger on every re-run |

Access:

- Row-level security is on, with no policies.
- `anon` and `authenticated` have no grants, so the publishable key cannot read the table.
- Only the secret key, used by `npm run store`, can read or write.

The migration is idempotent, so applying it twice is harmless.

### Re-running

`npm run store` evaluates the export and upserts all rows in batches of 500, `on conflict (referral_id)`. Re-running updates each row in place and never adds a duplicate. It then reads every row back and fails if any referral is missing, duplicated or stored with a different decision.

### Setup

1. **Create `.env.local` in the repo root.** Git ignores it (`.env.*`), so it is never committed. It needs:
   ```
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_SECRET_KEY=<secret key, server only>
   ```
2. **Apply the migration** with the Supabase CLI. It asks for your database password.
   ```bash
   npx supabase@latest link --project-ref <project-ref>
   npx supabase@latest db push
   ```
3. **Evaluate and store:**
   ```bash
   npm install
   npm run store
   ```

## Test results

On 2026-12-09, against the export (40 referrals) and the Supabase project `usnhevamifmqgokjxwnf`:

| | Result |
|---|---|
| `npm test` | **84 / 84 pass** (66 at the time of these results, plus 18 webhook tests added later): single signals, overlapping signals, priority order, missing values, missing payment, verification states, all three outcomes, docs audit, migration ↔ code consistency |
| Decisions | **APPROVE 31 · DENY 3 · HOLD 6** |
| By reason | `NO_MATCH` 31; `CARD_FINGERPRINT_MATCH` 3 (REF-00004, REF-00020, REF-00024); `STRIPE_CUSTOMER_UNVERIFIED` 2 (REF-00008, REF-00028); `BILLING_EMAIL_IS_REFERRER` 2 (REF-00012, REF-00032); `DEVICE_MATCH` 2 (REF-00016, REF-00036) |
| Stored | 40 rows, 40 distinct `referral_id`s. Every referral has exactly one decision, matching the computed one. |
| Re-run | Second `npm run store`: still 40 rows, `updated_at` advanced on all of them |
| Publishable key | `permission denied for table referral_credit_decisions` |

**Scope:** these counts cover the 40 referrals in this export only. They are not a sample of the full 1,600 referrals and should not be scaled up. Run `npm run store` with the full export to decide the rest.

## Stripe webhook (live decisions)

**URL:** `https://usnhevamifmqgokjxwnf.supabase.co/functions/v1/stripe-webhook`

This is a Supabase Edge Function ([`supabase/functions/stripe-webhook`](supabase/functions/stripe-webhook/index.ts)). It decides credit when a referral's first invoice is paid. All of its logic is in [`src/webhook.ts`](src/webhook.ts), which is tested in Node and bundled into `supabase/functions/_shared/policy.js` by `npm run build:function`. A test fails if the bundle is out of date.

### What happens on each event

1. **Check the signature.** The function verifies the `Stripe-Signature` header against `STRIPE_WEBHOOK_SECRET`. Anything else gets a 400. The function is deployed with `--no-verify-jwt`, because Stripe can't send a Supabase token, so this signature check is the only authentication.
2. **Skip repeats.** The event ID is claimed in `stripe_webhook_events`. If the same event arrives again, it returns `duplicate` and does nothing. An event that previously failed is processed again.
3. **Check the event qualifies.** It must be an `invoice.paid` event for a **first** invoice (`billing_reason = subscription_create`), with `status = paid`, `amount_paid > 0` and `metadata.referral_id` set. Anything else is logged as `ignored`.
4. **Load the referral** from `referrals`.
   - Not found → `referral_not_found`.
   - Metadata `referrer_user_id` or `invited_workspace_id` disagrees with the stored referral → `metadata_mismatch`, and no decision is made.
5. **Overwrite the payment fields with Stripe's values:**
   - invoice ID
   - paid date
   - amount
   - seats
   - invited Stripe customer
   - billing email
   - card fingerprint, read from the charge, and used only if the charge succeeded and wasn't refunded or disputed
6. **Decide with `decide()`.** The invoice's `customer` comes from Stripe itself, so a Stripe customer match is **confirmed** here: `STRIPE_CUSTOMER_MATCH` (DENY), not `STRIPE_CUSTOMER_UNVERIFIED`.
7. **Store the results.** The updated referral and the decision are upserted, and the event is marked `processed`.

On an error, the event is marked `error` and the function returns 500 so that Stripe retries.

### Tables added by [`20261215000000_create_referrals_and_webhook_events.sql`](supabase/migrations/20261215000000_create_referrals_and_webhook_events.sql)

| Table | Key | Content |
|---|---|---|
| `referrals` | `referral_id` | The export's 28 columns (text, as exported) + `updated_at`. Loaded by `npm run store`. The webhook refreshes the payment fields. |
| `stripe_webhook_events` | `event_id` | `type`, `livemode`, `invoice_id`, `referral_id`, `status` (`received` · `processed` · `ignored` · `referral_not_found` · `metadata_mismatch` · `error`), `decision`, `reason_code`, `detail`, timestamps |

Both tables have row-level security on and no grants to `anon` or `authenticated`.

### Setup

1. **Add the Stripe values to `.env.local`** (sandbox only):
   ```
   STRIPE_SECRET_KEY=rk_test_...      # restricted key: read Charges and PaymentIntents
   STRIPE_WEBHOOK_SECRET=whsec_...    # from the webhook endpoint in Stripe
   ```
2. **Apply the migrations:** `npx supabase@latest db push`
3. **Load the referrals:** `npm run store`
4. **Deploy:** `npm run deploy:function`
5. **Pass the Stripe values to the function** (keep the file out of git):
   ```bash
   grep -E '^STRIPE_' .env.local > /tmp/fn.env
   npx supabase@latest secrets set --env-file /tmp/fn.env --remote=<project-ref>
   rm /tmp/fn.env
   ```
6. **Point Stripe at the function.** In Stripe (test mode) → Developers → Webhooks, set the endpoint URL above and the event `invoice.paid`. The signing secret must be the one in `STRIPE_WEBHOOK_SECRET`.

### Smoke test on 2026-12-15 (live URL, test-mode sample event)

| Request | Response |
|---|---|
| No `Stripe-Signature` header | 400 `missing Stripe-Signature header` |
| Signed with the wrong secret | 400 `invalid signature` |
| Correctly signed sample `invoice.paid` | 200 `referral_not_found`: the sample's referral isn't among the 40 loaded referrals, so no decision was written |
| Same event again | 200 `duplicate` |

**Limitation:** decisions are only possible for referrals in the `referrals` table, which currently holds the 40 from the export. Load the full referral data before relying on live events.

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
  decision.ts     decide()/decideAll(): reason codes, priority, stored result shape
  store.ts        Load referrals, evaluate them and upsert into Supabase, then verify
  webhook.ts      Stripe invoice.paid → decision (bundled into the Edge Function)
  verifications.ts  Loads and validates data/verifications.json
  report.ts       Markdown report
  cli.ts          Command-line entry point
supabase/   CLI config, migrations, and the stripe-webhook Edge Function
test/       Dataset expectations, single-signal checks, decisions, docs audit
```

## Usage

```bash
npm install
npm test          # build + run all tests (decisions, signals, docs audit)
npm run classify  # print a decision and reason for every referral
npm run report    # regenerate examples/classification-report.md
npm run store     # decide every referral and upsert into Supabase (needs .env.local)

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

The CSV is **synthetic test data**. Its emails, IP addresses, device IDs, Stripe customer IDs and card fingerprints are not real people or payment records. It is committed so that every decision can be traced back to its source row. If you run this classifier on a real export, keep that export out of the repository.
