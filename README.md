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
| `npm test` | 66 / 66 pass at the time of these results (111 now, after the webhook work below): single signals, overlapping signals, priority order, missing values, missing payment, verification states, all three outcomes, docs audit, migration ↔ code consistency |
| Decisions | **APPROVE 31 · DENY 3 · HOLD 6** |
| By reason | `NO_MATCH` 31; `CARD_FINGERPRINT_MATCH` 3 (REF-00004, REF-00020, REF-00024); `STRIPE_CUSTOMER_UNVERIFIED` 2 (REF-00008, REF-00028); `BILLING_EMAIL_IS_REFERRER` 2 (REF-00012, REF-00032); `DEVICE_MATCH` 2 (REF-00016, REF-00036) |
| Stored | 40 rows, 40 distinct `referral_id`s. Every referral has exactly one decision, matching the computed one. |
| Re-run | Second `npm run store`: still 40 rows, `updated_at` advanced on all of them |
| Publishable key | `permission denied for table referral_credit_decisions` |

**Scope:** these counts cover the 40 referrals in this export only. They are not a sample of the full 1,600 referrals and should not be scaled up. Run `npm run store` with the full export to decide the rest.

## Invite link: how new referrals get saved

The webhook can only pay for referrals stored in `referrals`. The invite link saves them, and it fills in the subscription metadata the webhook reads, so the two always agree.

```
Referrer ──create──▶ create_referral_invite()  → code  → link: <INVITE_BASE_URL>?ref=<code>
                       (stores the referrer's user, workspace, Stripe customer, card, IP, device)

Invited user opens the link, signs up, creates a workspace
          ──accept──▶ accept_referral_invite(code, {user, email, workspace, plan, ip, device})
                       → new row in referrals (REF-xxxxxxxxxx, invite_code)
                       → subscription_metadata { referral_id, referrer_user_id, invited_workspace_id, plan }

Your backend creates the Stripe subscription with that metadata
          ──Stripe copies it to every invoice (subscription_details.metadata)──▶ stripe-webhook
```

### Using it from your backend

Both calls need the **secret key**. The publishable key is refused.

```ts
import { createClient } from "@supabase/supabase-js";
import { createInvite, acceptInvite } from "referral-credit-policy"; // src/invite.ts

const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY);
const rpc = async (fn, args) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };

// 1. Referrer asks for a link. Pass their Stripe customer, card fingerprint, IP and device, so the self-referral rules can compare against them.
const { url } = await createInvite(rpc, { referrer_user_id, referrer_email, referrer_workspace_id,
  referrer_stripe_customer_id, referrer_card_fingerprint, referrer_signup_ip, referrer_device_id }, INVITE_BASE_URL);

// 2. Invited user signed up through the link and created a workspace.
const { subscription_metadata } = await acceptInvite(rpc, linkOrCode, {
  invited_user_id, invited_email, invited_workspace_id, plan, invited_signup_ip, invited_device_id });

// 3. Create the subscription with exactly that metadata.
await stripe.checkout.sessions.create({ mode: "subscription", line_items, success_url,
  subscription_data: { metadata: subscription_metadata } });
```

From the terminal (`.env.local`; set `INVITE_BASE_URL` to your signup page to get links instead of bare codes):

```bash
npm run invite -- create U-110001 --from-referral REF-00001     # copies the referrer's details from that referral
npm run invite -- accept "<link-or-code>" --user <user-id> --email <email> --workspace <workspace-id> --plan plus
```

### Rules the database enforces

| Rule | How |
|---|---|
| Codes can't be guessed | 96 random bits (`gen_random_bytes(12)`), 24 hex characters |
| One referral per invited workspace | Unique index on `referrals.invited_workspace_id`. A second invite claiming the same workspace is refused. |
| Safe to retry | Accepting the same code for the same workspace returns the existing referral (`created: false`) |
| No self-invite by the same account | Refused if the invited user is the referrer, or the invited workspace is the referrer's own |
| Expired or revoked links | Refused (`expires_at`, `revoked_at` on `referral_invites`) |
| Server only | `referral_invites` has row-level security on and no grants. The two functions are executable only by the service role. |

Subtler self-referral, such as a shared card, Stripe customer, device or billing email, is still decided by `decide()` when the first invoice is paid, not at signup.

The plan in the metadata must match the plan the workspace actually subscribes to. If someone changes plan before the first invoice, the webhook sees `metadata_mismatch` and pays nothing. That's a safe default, but the referral needs a manual look.

## Stripe webhook: first-invoice referral credits

**URL:** `https://usnhevamifmqgokjxwnf.supabase.co/functions/v1/stripe-webhook`. This is a Supabase Edge Function, currently in sandbox mode.

When an invited workspace pays its **first** subscription invoice, the webhook decides whether the referrer earns credit, and pays it at most once.

The function has no rules of its own:
- **Whether** a referral earns credit comes from `decide()` in [`src/decision.ts`](src/decision.ts).
- **How much** it pays comes from one constant in [`src/credit.ts`](src/credit.ts):

```ts
export const REFERRAL_CREDIT = { currency: "usd", amountCents: { plus: 1000, business: 2000 } } as const;
```

These are $10 for Plus and $20 for Business, the amounts every referral in the export was paid. Only `APPROVE` pays. An approved referral on a plan with no amount is held as `UNKNOWN_PLAN`.

### Architecture

```
Stripe ──POST──▶ Edge Function (supabase/functions/stripe-webhook/index.ts)
                   │ 1. verifyStripeSignature          (src/stripeSignature.ts, HMAC-SHA256, 5-min tolerance)
                   │ 2. claim_stripe_event()  SQL       one row per event ID; 'busy' while another delivery runs
                   │ 3. handleStripeEvent()            (src/webhook.ts, pure, bundled into _shared/policy.js)
                   │      ├ eligibility, livemode, metadata ↔ stored referral, charge checks
                   │      ├ decide()                    (src/decision.ts)
                   │      └ REFERRAL_CREDIT             (src/credit.ts)
                   │ 4. record_first_invoice() SQL      ONE transaction, referral row locked:
                   │      first payment + decision + credit (unique constraints) + event status
                   ▼
               Postgres: referrals · referral_first_payments · referral_credit_decisions
                         referral_credits · stripe_webhook_events
```

### What stops a credit

| Situation | Outcome | Credit |
|---|---|---|
| Bad, missing or stale signature (over 5 minutes old) | HTTP 400 | — |
| Same event ID again | `duplicate` | — |
| Same event while another delivery is still processing it | HTTP 409; Stripe retries later | — |
| Not `invoice.paid` | `ignored` | — |
| `event.livemode` doesn't match `STRIPE_LIVEMODE`, e.g. a test event in production | `ignored` | — |
| `billing_reason` isn't `subscription_create`, e.g. a renewal | `ignored` | — |
| `status` isn't `paid`, `amount_paid` ≤ 0 or not whole cents, `amount_remaining` > 0, `total` ≠ `amount_paid`, no customer, no `paid_at`, no `referral_id` | `ignored` | — |
| Referral not in `referrals` | `referral_not_found` | — |
| Metadata `referrer_user_id` or `invited_workspace_id` missing or different from the stored referral, or `plan` different | `metadata_mismatch` | — |
| No charge could be read from Stripe | HTTP 503; nothing written; Stripe retries | — |
| Charge not `succeeded`, refunded (fully or partly), or disputed | `payment_not_settled` | — |
| Charge amount ≠ invoice `amount_paid` | `payment_mismatch` | — |
| Referral already credited (`credit_status = credited`, which covers all 40 export rows, or a row in `referral_credits`) | `already_credited` | — |
| A different invoice was already recorded as this referral's first | `referral_already_paid` | — |
| `decide()` returns DENY or HOLD | `decided` (decision stored) | — |
| `decide()` returns APPROVE | `credited` | **one row in `referral_credits`** |

The stored referral is authoritative. The plan used for the credit is the stored one; the metadata is only cross-checked against it. A Stripe customer match is confirmed by the invoice's own `customer`, which comes from Stripe.

**Two payload details from the brief that I adjusted:**
- **`paid` field:** the invoice's `paid` flag is deprecated in newer Stripe API versions, so the function checks `status === "paid"` instead.
- **Plan location:** `plan` is in `subscription_details.metadata`, not `lines.data[0].metadata`, which is empty in the sample.

The card fingerprint is on the **charge**, not the invoice. If the event doesn't link a charge (`charge` / `payment_intent`), the function fetches the invoice with the API version pinned to `2024-06-20` and follows it to the charge.

### Protection against duplicate credits

Checking event IDs isn't enough on its own, so the database enforces it. `referral_credits` has **four unique keys**:
- `referral_id`
- `invited_user_id`
- `stripe_event_id`
- `stripe_invoice_id`

`record_first_invoice()` locks the referral row (`select … for update`), then:
- writes the first payment, the decision and the credit in one transaction
- inserts the credit with `on conflict do nothing`

Concurrent deliveries for the same referral therefore run one after another, and at most one credit can ever be inserted.

### Database migrations

| File | Adds |
|---|---|
| `20261209000000_create_referral_credit_decisions.sql` | `referral_credit_decisions` |
| `20261215000000_create_referrals_and_webhook_events.sql` | `referrals` (the export's 28 columns), `stripe_webhook_events` |
| `20261216000000_first_invoice_credits.sql` | Three things: `referral_first_payments` (money in **cents**, `timestamptz` in UTC, card **fingerprint only**); `referral_credits` (four unique keys); and the SQL functions `claim_stripe_event`, `finish_stripe_event` and `record_first_invoice`, which only the service role can call. It also adds new event statuses and the `UNKNOWN_PLAN` reason. |
| `20261217000000_referral_invites.sql` | `referral_invites`; `referrals.invite_code`; a unique index on `referrals.invited_workspace_id`; `create_referral_invite` and `accept_referral_invite` |

All tables have row-level security on, and `anon` and `authenticated` get no access. No full card numbers, last4 or CVCs are stored.

### Environment variables

See [`.env.example`](.env.example). Real values go in `.env.local`, which git ignores via `.env` and `.env.*`, with `!.env.example` allowed through.

| Variable | Where it's used | Value |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | `npm run store`, `npm run test:live` | Supabase → Project settings → API keys |
| `SUPABASE_PUBLISHABLE_KEY` | `npm run test:live` (checks it is refused) | as above |
| `STRIPE_SECRET_KEY` | Function secret | `sk_test_…` or a restricted `rk_test_…` with **read** on Invoices, Charges and PaymentIntents |
| `STRIPE_WEBHOOK_SECRET` | Function secret | `whsec_…` from the Stripe endpoint |
| `STRIPE_LIVEMODE` | Function secret | `true` **only** in production; otherwise only test events count |

If an env file was ever tracked, stop tracking it without deleting it: `git rm --cached .env && git commit -m "Stop tracking .env"`. Then rotate every key it contained, because it is still in git history.

### Setup

```bash
npm install
npx supabase@latest link --project-ref <ref> && npx supabase@latest db push   # migrations
npm run store                                                                # load referrals + decisions
npm run deploy:function                                                      # bundle + deploy
grep -E '^STRIPE_' .env.local > /tmp/fn.env \
  && npx supabase@latest secrets set --env-file /tmp/fn.env --remote=<ref> && rm /tmp/fn.env
```

**Stripe Dashboard (test mode):**
1. Go to Developers → Webhooks → Add endpoint.
2. Use the URL above and select only the event `invoice.paid`.
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET` and set it again with the command above.
4. Put `referral_id`, `referrer_user_id`, `invited_workspace_id` and `plan` in the **subscription metadata** when the subscription is created.

### Testing with the Stripe CLI

```bash
stripe login
stripe listen --forward-to https://<ref>.supabase.co/functions/v1/stripe-webhook --events invoice.paid
# prints a whsec_ for this session: set it as STRIPE_WEBHOOK_SECRET while testing
stripe trigger invoice.paid --override subscription:metadata.referral_id=<a stored referral id>
```

`stripe trigger` creates test-mode objects in your sandbox only. Unless the metadata matches a stored referral, the result is `referral_not_found` or `metadata_mismatch`.

### Test results (2026-12-16)

**`npm test`: 118 / 118 pass** (111 webhook-era tests plus 7 invite tests). The webhook tests cover every scenario from the brief:

| # | Scenario | Result |
|---|---|---|
| 1 | Valid first payment | `credited`, 1000¢ Plus / 2000¢ Business |
| 2 | Duplicate event ID | `duplicate`, one credit |
| 3 | Same referral, different event ID | `already_credited`; a second invoice gives `referral_already_paid` |
| 4 | Renewal (`subscription_cycle`) | `ignored` |
| 5 | Unpaid, amount still due, or $0 | `ignored` |
| 6 | Missing, wrong-secret, tampered, replayed or malformed signature | rejected |
| 7 | Test event in production, live event in the sandbox | `ignored` |
| 8 | Missing referral metadata | `ignored` |
| 9 | Nonexistent referral | `referral_not_found` |
| 10–11 | Mismatched referrer or workspace (also missing ID, different plan) | `metadata_mismatch` |
| 12–13 | Refunded (full or partial) or disputed | `payment_not_settled` |
| 14 | Two simultaneous deliveries of the same event; two simultaneous events for one referral | exactly one credit |
| 15 | No charge (throws, nothing written), charge amount wrong, malformed payload | no credit |

Further tests check DENY, HOLD and `UNKNOWN_PLAN` (nothing paid), that already-credited export rows aren't paid again, and that the function bundle is up to date.

**`npm run test:live`: all pass,** against the deployed function and the real database:

| Check | Result |
|---|---|
| Unsigned request, wrong signature | 400, 400 |
| Signed sample event for a referral that isn't stored | `referral_not_found`, then `duplicate` |
| 5 simultaneous `record_first_invoice` calls for one temporary referral | **exactly 1 credited** (1000 usd), 4 `already_credited` |
| Publishable key calling the award function or reading credits | 401 |
| Invite created, then accepted | 24-hex code; new referral saved with the referrer's side and `invite_code`; metadata = the 4 webhook fields |
| Accept again, self-invite, second invite for same workspace, expired invite, publishable key | same referral returned; refused; refused; refused; 401 |
| Signed `invoice.paid` carrying the invite's metadata | Webhook finds the referral and passes the metadata checks. It stops at the Stripe charge lookup because the sample's charge isn't in the sandbox: recorded as `error`, nothing paid. |
| Cleanup | temporary rows deleted |

The live check makes no Stripe calls and no payments.

### Remaining limitations

- **Referral data:** new referrals are saved through the invite link. The 40 imported from the export are all already `credited`. Any older referrals that never went through an invite link have to be imported with `npm run store` before their first invoices can pay.
- **Signup integration:** your signup flow has to call `acceptInvite` and pass `subscription_metadata` to Stripe. This repo can't reach your app, so that wiring is yours.
- **Full path not tested live:** the end-to-end path with a real test-mode charge has not been run, because no Stripe CLI was available here. Run the CLI steps above to cover it.
- **Refunds after the credit:** a refund or dispute *after* the credit was paid does not reverse it. A `charge.refunded` / `charge.dispute.created` handler would be needed for clawbacks.
- **HOLD reviews:** there is no tool yet to resolve held referrals and then pay them.
- **Stuck events:** an event stuck in `received`, for example after a crash, becomes retryable after 2 minutes.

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
  webhook.ts      Stripe invoice.paid → decision + credit (pure; injected I/O)
  credit.ts       REFERRAL_CREDIT: the credit amount per plan, in cents
  stripeSignature.ts  Stripe signature check (Web Crypto)
  edge.ts         Entry bundled into supabase/functions/_shared/policy.js
  invite.ts       Invite links: createInvite / acceptInvite, subscription metadata
  inviteCli.ts    npm run invite -- create | accept
scripts/    live-check.mjs: live endpoint and concurrency checks (npm run test:live)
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
