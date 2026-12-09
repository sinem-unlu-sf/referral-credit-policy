-- One credit decision per referral. Written by `npm run store`; safe to re-run.
-- Idempotent so it can be applied by `supabase db push` or run directly without failing.

create table if not exists public.referral_credit_decisions (
  referral_id     text primary key,
  decision        text not null check (decision in ('APPROVE', 'DENY', 'HOLD')),
  reason_code     text not null check (reason_code in (
                    'CARD_FINGERPRINT_MATCH',
                    'STRIPE_CUSTOMER_MATCH',
                    'STRIPE_CUSTOMER_UNVERIFIED',
                    'BILLING_EMAIL_IS_REFERRER',
                    'DEVICE_MATCH',
                    'NO_QUALIFYING_PAYMENT',
                    'NO_MATCH')),
  -- Every matched signal, including weak and informational ones and those that did not decide.
  matched_signals jsonb not null default '[]'::jsonb check (jsonb_typeof(matched_signals) = 'array'),
  explanation     text not null,
  evaluated_at    timestamptz not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A reason code always implies the same decision.
  constraint reason_matches_decision check (
    (reason_code in ('CARD_FINGERPRINT_MATCH', 'STRIPE_CUSTOMER_MATCH') and decision = 'DENY') or
    (reason_code in ('STRIPE_CUSTOMER_UNVERIFIED', 'BILLING_EMAIL_IS_REFERRER', 'DEVICE_MATCH', 'NO_QUALIFYING_PAYMENT') and decision = 'HOLD') or
    (reason_code = 'NO_MATCH' and decision = 'APPROVE')
  )
);

create index if not exists referral_credit_decisions_decision_idx
  on public.referral_credit_decisions (decision);

create or replace function public.set_referral_credit_decisions_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists referral_credit_decisions_updated_at on public.referral_credit_decisions;
create trigger referral_credit_decisions_updated_at
  before update on public.referral_credit_decisions
  for each row execute function public.set_referral_credit_decisions_updated_at();

-- Decisions contain payment and device data: no access with the publishable/anon key.
-- With RLS on and no policies, only the secret (service role) key can read or write.
alter table public.referral_credit_decisions enable row level security;
revoke all on public.referral_credit_decisions from anon, authenticated;
