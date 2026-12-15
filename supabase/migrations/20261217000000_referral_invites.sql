-- Invite links: the piece that saves new referrals.
--
-- 1. create_referral_invite(): a referrer gets an invite code (the link is <INVITE_BASE_URL>?ref=<code>).
-- 2. accept_referral_invite(): when an invited user signs up through the link and creates a
--    workspace, a row is written to public.referrals and the subscription metadata the
--    stripe-webhook reads is returned, to be copied into the Stripe subscription.
-- Only the server (service role / secret key) can call either. Idempotent migration.

create table if not exists public.referral_invites (
  code                         text primary key,
  referrer_user_id             text not null check (referrer_user_id <> ''),
  referrer_email               text not null default '',
  referrer_workspace_id        text not null default '',
  -- Captured when the invite is created, so the self-referral rules have the referrer's side.
  referrer_stripe_customer_id  text not null default '',
  referrer_card_fingerprint    text not null default '',
  referrer_signup_ip           text not null default '',
  referrer_device_id           text not null default '',
  created_at                   timestamptz not null default now(),
  expires_at                   timestamptz,
  revoked_at                   timestamptz
);
create index if not exists referral_invites_referrer_idx on public.referral_invites (referrer_user_id);

alter table public.referrals add column if not exists invite_code text references public.referral_invites (code);

-- One referral per invited workspace: a second invite link cannot claim the same workspace.
create unique index if not exists referrals_invited_workspace_unique
  on public.referrals (invited_workspace_id) where invited_workspace_id <> '';

alter table public.referral_invites enable row level security;
revoke all on public.referral_invites from anon, authenticated;

-- ---------------------------------------------------------------------------------
-- p = { referrer_user_id, referrer_email, referrer_workspace_id, referrer_stripe_customer_id,
--       referrer_card_fingerprint, referrer_signup_ip, referrer_device_id, expires_at? }
create or replace function public.create_referral_invite(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_code text := encode(extensions.gen_random_bytes(12), 'hex');  -- 96 bits: not guessable
  v_row public.referral_invites%rowtype;
begin
  if coalesce(p ->> 'referrer_user_id', '') = '' then raise exception 'referrer_user_id is required'; end if;
  insert into public.referral_invites (
    code, referrer_user_id, referrer_email, referrer_workspace_id, referrer_stripe_customer_id,
    referrer_card_fingerprint, referrer_signup_ip, referrer_device_id, expires_at)
  values (
    v_code, p ->> 'referrer_user_id', coalesce(p ->> 'referrer_email', ''), coalesce(p ->> 'referrer_workspace_id', ''),
    coalesce(p ->> 'referrer_stripe_customer_id', ''), coalesce(p ->> 'referrer_card_fingerprint', ''),
    coalesce(p ->> 'referrer_signup_ip', ''), coalesce(p ->> 'referrer_device_id', ''),
    nullif(p ->> 'expires_at', '')::timestamptz)
  returning * into v_row;
  return jsonb_build_object('code', v_row.code, 'referrer_user_id', v_row.referrer_user_id,
                            'created_at', v_row.created_at, 'expires_at', v_row.expires_at);
end;
$$;

-- p = { invited_user_id, invited_email, invited_workspace_id, plan, invited_signup_ip, invited_device_id }
-- Returns { referral_id, created, subscription_metadata: { referral_id, referrer_user_id, invited_workspace_id, plan } }.
-- Re-running for the same code and workspace returns the existing referral (safe to retry).
create or replace function public.accept_referral_invite(p_code text, p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_inv public.referral_invites%rowtype;
  v_ref public.referrals%rowtype;
  v_ws text := coalesce(p ->> 'invited_workspace_id', '');
  v_user text := coalesce(p ->> 'invited_user_id', '');
  v_email text := lower(coalesce(p ->> 'invited_email', ''));
  v_plan text := lower(coalesce(p ->> 'plan', ''));
  v_created boolean := false;
begin
  if v_ws = '' or v_user = '' or v_plan = '' then
    raise exception 'invited_user_id, invited_workspace_id and plan are required';
  end if;

  select * into v_inv from public.referral_invites where code = p_code;
  if not found then raise exception 'invite % not found', p_code using errcode = 'P0002'; end if;
  if v_inv.revoked_at is not null then raise exception 'invite % is revoked', p_code; end if;
  if v_inv.expires_at is not null and v_inv.expires_at < now() then raise exception 'invite % has expired', p_code; end if;
  -- The same account or workspace cannot be its own referral. (Subtler self-referral is for decide().)
  if v_user = v_inv.referrer_user_id then raise exception 'invited user is the referrer'; end if;
  if v_inv.referrer_workspace_id <> '' and v_ws = v_inv.referrer_workspace_id then raise exception 'invited workspace is the referrer''s'; end if;

  select * into v_ref from public.referrals where invited_workspace_id = v_ws;
  if found then
    if v_ref.invite_code is distinct from p_code then
      raise exception 'workspace % is already a referral of another invite', v_ws using errcode = '23505';
    end if;
  else
    insert into public.referrals (
      referral_id, invite_code,
      referrer_user_id, referrer_email, referrer_workspace_id, referrer_stripe_customer_id,
      referrer_card_fingerprint, referrer_signup_ip, referrer_device_id,
      invite_sent_at, invited_email, invited_email_domain, invited_user_id, invited_workspace_id,
      workspace_created_at, invited_signup_ip, invited_device_id, plan)
    values (
      'REF-' || upper(encode(extensions.gen_random_bytes(5), 'hex')), p_code,
      v_inv.referrer_user_id, v_inv.referrer_email, v_inv.referrer_workspace_id, v_inv.referrer_stripe_customer_id,
      v_inv.referrer_card_fingerprint, v_inv.referrer_signup_ip, v_inv.referrer_device_id,
      to_char(v_inv.created_at at time zone 'utc', 'YYYY-MM-DD'), v_email, split_part(v_email, '@', 2), v_user, v_ws,
      to_char(now() at time zone 'utc', 'YYYY-MM-DD'), coalesce(p ->> 'invited_signup_ip', ''),
      coalesce(p ->> 'invited_device_id', ''), v_plan)
    returning * into v_ref;
    v_created := true;
  end if;

  return jsonb_build_object(
    'referral_id', v_ref.referral_id,
    'created', v_created,
    'subscription_metadata', jsonb_build_object(
      'referral_id', v_ref.referral_id,
      'referrer_user_id', v_ref.referrer_user_id,
      'invited_workspace_id', v_ref.invited_workspace_id,
      'plan', v_ref.plan));
end;
$$;

revoke all on function public.create_referral_invite(jsonb) from public, anon, authenticated;
revoke all on function public.accept_referral_invite(text, jsonb) from public, anon, authenticated;
grant execute on function public.create_referral_invite(jsonb) to service_role;
grant execute on function public.accept_referral_invite(text, jsonb) to service_role;
