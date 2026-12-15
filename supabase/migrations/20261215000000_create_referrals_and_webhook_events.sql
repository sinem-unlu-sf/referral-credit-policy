-- Referral records the webhook compares against, and a log of Stripe webhook events.
-- Idempotent: safe to apply more than once.

-- One row per referral, mirroring the export's 28 columns (kept as text, exactly as exported).
-- The webhook overwrites the payment fields with values read from Stripe.
create table if not exists public.referrals (
  referral_id                  text primary key,
  referrer_user_id             text not null default '',
  referrer_email               text not null default '',
  referrer_workspace_id        text not null default '',
  referrer_stripe_customer_id  text not null default '',
  referrer_card_fingerprint    text not null default '',
  referrer_signup_ip           text not null default '',
  referrer_device_id           text not null default '',
  invite_sent_at               text not null default '',
  invited_email                text not null default '',
  invited_email_domain         text not null default '',
  invited_user_id              text not null default '',
  invited_workspace_id         text not null default '',
  workspace_created_at         text not null default '',
  invited_signup_ip            text not null default '',
  invited_device_id            text not null default '',
  invited_stripe_customer_id   text not null default '',
  invited_card_fingerprint     text not null default '',
  invited_billing_email        text not null default '',
  stripe_invoice_id            text not null default '',
  first_invoice_paid_at        text not null default '',
  first_payment_amount         text not null default '',
  plan                         text not null default '',
  seat_count                   text not null default '',
  credit_status                text not null default '',
  credit_amount                text not null default '',
  credited_at                  text not null default '',
  confirmed_self_invite        text not null default '',
  updated_at                   timestamptz not null default now()
);

-- One row per Stripe event ID: makes redelivered events no-ops.
create table if not exists public.stripe_webhook_events (
  event_id      text primary key,
  type          text not null,
  livemode      boolean not null,
  invoice_id    text,
  referral_id   text,
  status        text not null check (status in (
                  'received',            -- being processed
                  'processed',           -- decision stored
                  'ignored',             -- not a first-invoice invoice.paid event
                  'referral_not_found',  -- metadata.referral_id not in public.referrals
                  'metadata_mismatch',   -- metadata disagrees with the stored referral
                  'error')),             -- failed; Stripe will retry
  decision      text,
  reason_code   text,
  detail        text,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz
);

create index if not exists stripe_webhook_events_referral_idx on public.stripe_webhook_events (referral_id);

-- Payment, device and email data: no access with the publishable/anon key.
alter table public.referrals enable row level security;
alter table public.stripe_webhook_events enable row level security;
revoke all on public.referrals from anon, authenticated;
revoke all on public.stripe_webhook_events from anon, authenticated;
