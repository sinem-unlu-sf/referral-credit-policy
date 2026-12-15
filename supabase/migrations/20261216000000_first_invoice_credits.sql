-- First-invoice payments, credit awards, and the atomic functions the stripe-webhook calls.
-- Duplicate credits are prevented by unique constraints, not only by event-ID checks:
-- one credit per referral, per invited user, per Stripe event and per Stripe invoice.
-- Idempotent: safe to apply more than once.

-- ---------------------------------------------------------------------------------
-- The invited workspace's first paid invoice, as read from Stripe. Money in cents, times in UTC.
-- Only the card fingerprint is kept: never card numbers, last4 or CVC.
create table if not exists public.referral_first_payments (
  referral_id                 text primary key references public.referrals (referral_id),
  stripe_event_id             text not null,
  stripe_invoice_id           text not null unique,
  first_invoice_paid_at       timestamptz not null,
  first_payment_amount_cents  bigint not null check (first_payment_amount_cents > 0),
  currency                    text not null,
  seat_count                  integer check (seat_count is null or seat_count > 0),
  plan                        text not null,
  invited_stripe_customer_id  text not null,
  invited_billing_email       text,
  invited_card_fingerprint    text,
  payment_status              text not null check (payment_status = 'succeeded'),
  livemode                    boolean not null,
  created_at                  timestamptz not null default now()
);

-- One row per credit paid. Each unique constraint blocks a different kind of double award.
create table if not exists public.referral_credits (
  referral_id        text primary key references public.referrals (referral_id),
  invited_user_id    text unique,              -- one first-invoice credit per invited user
  stripe_event_id    text not null unique,
  stripe_invoice_id  text not null unique,
  amount_cents       integer not null check (amount_cents > 0),
  currency           text not null,
  plan               text not null,
  livemode           boolean not null,
  awarded_at         timestamptz not null default now()
);

alter table public.referral_first_payments enable row level security;
alter table public.referral_credits enable row level security;
revoke all on public.referral_first_payments from anon, authenticated;
revoke all on public.referral_credits from anon, authenticated;

-- ---------------------------------------------------------------------------------
-- New webhook outcomes. 'processed' stays valid for rows written before this migration.
alter table public.stripe_webhook_events drop constraint if exists stripe_webhook_events_status_check;
alter table public.stripe_webhook_events add constraint stripe_webhook_events_status_check check (status in (
  'received', 'processed', 'credited', 'decided', 'ignored', 'referral_not_found', 'metadata_mismatch',
  'payment_not_settled', 'payment_mismatch', 'already_credited', 'referral_already_paid', 'error'));
alter table public.stripe_webhook_events add column if not exists credit_awarded boolean not null default false;

-- UNKNOWN_PLAN: approved but no credit amount configured for the plan (held).
alter table public.referral_credit_decisions drop constraint if exists referral_credit_decisions_reason_code_check;
alter table public.referral_credit_decisions drop constraint if exists reason_matches_decision;
alter table public.referral_credit_decisions add constraint referral_credit_decisions_reason_code_check check (reason_code in (
  'CARD_FINGERPRINT_MATCH', 'STRIPE_CUSTOMER_MATCH', 'STRIPE_CUSTOMER_UNVERIFIED', 'BILLING_EMAIL_IS_REFERRER',
  'DEVICE_MATCH', 'NO_QUALIFYING_PAYMENT', 'UNKNOWN_PLAN', 'NO_MATCH'));
alter table public.referral_credit_decisions add constraint reason_matches_decision check (
  (reason_code in ('CARD_FINGERPRINT_MATCH', 'STRIPE_CUSTOMER_MATCH') and decision = 'DENY') or
  (reason_code in ('STRIPE_CUSTOMER_UNVERIFIED', 'BILLING_EMAIL_IS_REFERRER', 'DEVICE_MATCH', 'NO_QUALIFYING_PAYMENT', 'UNKNOWN_PLAN') and decision = 'HOLD') or
  (reason_code = 'NO_MATCH' and decision = 'APPROVE'));

-- ---------------------------------------------------------------------------------
-- Claim a Stripe event: 'new' (process it), 'done' (already handled), 'busy' (another
-- delivery is processing it right now; answer 5xx so Stripe retries later).
create or replace function public.claim_stripe_event(
  p_event_id text, p_type text, p_livemode boolean, p_invoice_id text, p_referral_id text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_status text;
  v_received timestamptz;
begin
  insert into public.stripe_webhook_events (event_id, type, livemode, invoice_id, referral_id, status)
  values (p_event_id, p_type, p_livemode, p_invoice_id, p_referral_id, 'received')
  on conflict (event_id) do nothing;
  if found then return 'new'; end if;

  select status, received_at into v_status, v_received
  from public.stripe_webhook_events where event_id = p_event_id for update;
  if v_status = 'received' and v_received > now() - interval '2 minutes' then return 'busy'; end if;
  if v_status not in ('received', 'error') then return 'done'; end if;

  update public.stripe_webhook_events
  set status = 'received', received_at = now(), detail = null, processed_at = null
  where event_id = p_event_id;
  return 'new';
end;
$$;

-- Record an outcome that writes nothing else (ignored, not found, mismatch, payment problems, error).
create or replace function public.finish_stripe_event(p_event_id text, p_status text, p_detail text)
returns void language sql security invoker set search_path = '' as $$
  update public.stripe_webhook_events
  set status = p_status, detail = p_detail, processed_at = now()
  where event_id = p_event_id;
$$;

-- Store the first payment, the decision and (for APPROVE) the credit in ONE transaction,
-- holding a lock on the referral so concurrent deliveries for it run one at a time.
-- p = { event_id, referral_id, referral: {text fields}, payment: {...}, decision: {...}, credit: {amount_cents, currency} | null }
create or replace function public.record_first_invoice(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_ref public.referrals%rowtype;
  v_paid_invoice text;
  v_outcome text;
  v_awarded boolean := false;
  v_rows integer;
  v_pay jsonb := p -> 'payment';
  v_dec jsonb := p -> 'decision';
  v_rec jsonb := p -> 'referral';
  v_credit jsonb := p -> 'credit';
begin
  select * into v_ref from public.referrals where referral_id = p ->> 'referral_id' for update;
  if not found then raise exception 'referral % not found', p ->> 'referral_id'; end if;

  select stripe_invoice_id into v_paid_invoice
  from public.referral_first_payments where referral_id = v_ref.referral_id;

  if v_paid_invoice is not null and v_paid_invoice <> v_pay ->> 'stripe_invoice_id' then
    v_outcome := 'referral_already_paid';            -- a different invoice already counted as first
  elsif v_ref.credit_status = 'credited'
     or exists (select 1 from public.referral_credits where referral_id = v_ref.referral_id) then
    v_outcome := 'already_credited';
  else
    insert into public.referral_first_payments (
      referral_id, stripe_event_id, stripe_invoice_id, first_invoice_paid_at, first_payment_amount_cents,
      currency, seat_count, plan, invited_stripe_customer_id, invited_billing_email,
      invited_card_fingerprint, payment_status, livemode)
    values (
      v_ref.referral_id, p ->> 'event_id', v_pay ->> 'stripe_invoice_id', (v_pay ->> 'first_invoice_paid_at')::timestamptz,
      (v_pay ->> 'first_payment_amount_cents')::bigint, v_pay ->> 'currency', (v_pay ->> 'seat_count')::integer,
      v_pay ->> 'plan', v_pay ->> 'invited_stripe_customer_id', nullif(v_pay ->> 'invited_billing_email', ''),
      nullif(v_pay ->> 'invited_card_fingerprint', ''), v_pay ->> 'payment_status', (v_pay ->> 'livemode')::boolean)
    on conflict (referral_id) do nothing;

    update public.referrals set
      stripe_invoice_id          = v_rec ->> 'stripe_invoice_id',
      first_invoice_paid_at      = v_rec ->> 'first_invoice_paid_at',
      first_payment_amount       = v_rec ->> 'first_payment_amount',
      invited_stripe_customer_id = v_rec ->> 'invited_stripe_customer_id',
      invited_billing_email      = v_rec ->> 'invited_billing_email',
      invited_card_fingerprint   = v_rec ->> 'invited_card_fingerprint',
      seat_count                 = v_rec ->> 'seat_count',
      plan                       = v_rec ->> 'plan',
      updated_at                 = now()
    where referral_id = v_ref.referral_id;

    insert into public.referral_credit_decisions (referral_id, decision, reason_code, matched_signals, explanation, evaluated_at)
    values (v_ref.referral_id, v_dec ->> 'decision', v_dec ->> 'reason_code', v_dec -> 'matched_signals',
            v_dec ->> 'explanation', (v_dec ->> 'evaluated_at')::timestamptz)
    on conflict (referral_id) do update set
      decision = excluded.decision, reason_code = excluded.reason_code, matched_signals = excluded.matched_signals,
      explanation = excluded.explanation, evaluated_at = excluded.evaluated_at;

    if v_dec ->> 'decision' = 'APPROVE' and jsonb_typeof(v_credit) = 'object' then
      insert into public.referral_credits (
        referral_id, invited_user_id, stripe_event_id, stripe_invoice_id, amount_cents, currency, plan, livemode)
      values (
        v_ref.referral_id, nullif(v_ref.invited_user_id, ''), p ->> 'event_id', v_pay ->> 'stripe_invoice_id',
        (v_credit ->> 'amount_cents')::integer, v_credit ->> 'currency', v_pay ->> 'plan', (v_pay ->> 'livemode')::boolean)
      on conflict do nothing;                         -- any of the unique constraints
      get diagnostics v_rows = row_count;
      v_awarded := v_rows = 1;
      if v_awarded then
        update public.referrals set
          credit_status = 'credited',
          credit_amount = to_char(((v_credit ->> 'amount_cents')::integer) / 100.0, 'FM999999990.00'),
          credited_at   = to_char(now() at time zone 'utc', 'YYYY-MM-DD')
        where referral_id = v_ref.referral_id;
        v_outcome := 'credited';
      else
        v_outcome := 'already_credited';              -- e.g. this invited user was credited via another referral
      end if;
    else
      v_outcome := 'decided';                         -- HOLD or DENY: stored, nothing paid
    end if;
  end if;

  update public.stripe_webhook_events set
    status = v_outcome, decision = v_dec ->> 'decision', reason_code = v_dec ->> 'reason_code',
    credit_awarded = v_awarded, processed_at = now(), detail = null
  where event_id = p ->> 'event_id';

  return jsonb_build_object('outcome', v_outcome, 'credit_awarded', v_awarded);
end;
$$;

-- Only the server (service role / secret key) may call these.
revoke all on function public.claim_stripe_event(text, text, boolean, text, text) from public, anon, authenticated;
revoke all on function public.finish_stripe_event(text, text, text) from public, anon, authenticated;
revoke all on function public.record_first_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.claim_stripe_event(text, text, boolean, text, text) to service_role;
grant execute on function public.finish_stripe_event(text, text, text) to service_role;
grant execute on function public.record_first_invoice(jsonb) to service_role;
