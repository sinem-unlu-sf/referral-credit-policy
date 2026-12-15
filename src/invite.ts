/**
 * Invite links: how new referrals get saved.
 *
 *   1. createInvite()  → a referrer gets a code; the link is `${INVITE_BASE_URL}?ref=<code>`.
 *   2. acceptInvite()  → when the invited user signs up through the link and creates a workspace,
 *                        a row is written to public.referrals and the subscription metadata is
 *                        returned. Copy it into the Stripe subscription; Stripe then puts it on
 *                        every invoice as `subscription_details.metadata`, which the
 *                        stripe-webhook reads and cross-checks against the stored referral.
 *
 * Writes happen in SQL (create_referral_invite / accept_referral_invite, migration
 * 20261217000000), callable only with the secret key. This module validates input and shapes data.
 */
import type { ReferralRecord } from "./types.js";
import type { StripeMetadata } from "./webhook.js";

export const INVITE_QUERY_PARAM = "ref";
const CODE_PATTERN = /^[0-9a-f]{24}$/;

export interface InviteReferrer {
  referrer_user_id: string;
  referrer_email?: string;
  referrer_workspace_id?: string;
  /** The referrer's side of the self-referral checks, captured when the link is created. */
  referrer_stripe_customer_id?: string;
  referrer_card_fingerprint?: string;
  referrer_signup_ip?: string;
  referrer_device_id?: string;
  /** ISO timestamp; omit for a link that does not expire. */
  expires_at?: string;
}

export interface InviteAcceptance {
  invited_user_id: string;
  invited_email: string;
  invited_workspace_id: string;
  /** The plan the invited workspace subscribes to (must have an amount in REFERRAL_CREDIT to be paid). */
  plan: string;
  invited_signup_ip?: string;
  invited_device_id?: string;
}

/** Exactly what the stripe-webhook reads from the subscription and checks against the stored referral. */
export type SubscriptionMetadata = Required<Pick<StripeMetadata, "referral_id" | "referrer_user_id" | "invited_workspace_id" | "plan">>;

export interface AcceptedInvite {
  referral_id: string;
  /** false when this workspace had already accepted this invite (safe retry). */
  created: boolean;
  subscription_metadata: SubscriptionMetadata;
}

/** Calls a Postgres function (e.g. supabase-js `db.rpc`). Injected so this module has no client dependency. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export function inviteUrl(baseUrl: string, code: string): string {
  if (!isInviteCode(code)) throw new Error("invalid invite code");
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("INVITE_BASE_URL must be https");
  url.searchParams.set(INVITE_QUERY_PARAM, code);
  return url.toString();
}

export function isInviteCode(code: unknown): code is string {
  return typeof code === "string" && CODE_PATTERN.test(code);
}

/** The code from an invite link (or a bare code), or null. */
export function parseInviteCode(linkOrCode: string): string | null {
  const raw = linkOrCode.trim();
  if (isInviteCode(raw)) return raw;
  try {
    const code = new URL(raw).searchParams.get(INVITE_QUERY_PARAM);
    return isInviteCode(code) ? code : null;
  } catch {
    return null;
  }
}

export function referrerProblems(r: InviteReferrer): string[] {
  const out: string[] = [];
  if (!r.referrer_user_id?.trim()) out.push("referrer_user_id is required");
  if (r.expires_at && Number.isNaN(Date.parse(r.expires_at))) out.push("expires_at is not a timestamp");
  return out;
}

export function acceptanceProblems(a: InviteAcceptance): string[] {
  const out: string[] = [];
  if (!a.invited_user_id?.trim()) out.push("invited_user_id is required");
  if (!a.invited_workspace_id?.trim()) out.push("invited_workspace_id is required");
  if (!a.plan?.trim()) out.push("plan is required");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.invited_email ?? "")) out.push("invited_email is not an email address");
  return out;
}

/** The metadata for a stored referral: the same four values the webhook cross-checks. */
export function subscriptionMetadata(r: Pick<ReferralRecord, "referral_id" | "referrer_user_id" | "invited_workspace_id" | "plan">): SubscriptionMetadata {
  return {
    referral_id: r.referral_id,
    referrer_user_id: r.referrer_user_id,
    invited_workspace_id: r.invited_workspace_id,
    plan: r.plan,
  };
}

export async function createInvite(rpc: Rpc, referrer: InviteReferrer, baseUrl: string): Promise<{ code: string; url: string }> {
  const problems = referrerProblems(referrer);
  if (problems.length) throw new Error(problems.join("; "));
  const res = (await rpc("create_referral_invite", { p: referrer })) as { code?: unknown };
  if (!isInviteCode(res?.code)) throw new Error("create_referral_invite returned no code");
  return { code: res.code, url: inviteUrl(baseUrl, res.code) };
}

export async function acceptInvite(rpc: Rpc, linkOrCode: string, acceptance: InviteAcceptance): Promise<AcceptedInvite> {
  const code = parseInviteCode(linkOrCode);
  if (!code) throw new Error("not an invite link or code");
  const problems = acceptanceProblems(acceptance);
  if (problems.length) throw new Error(problems.join("; "));
  const res = (await rpc("accept_referral_invite", {
    p_code: code,
    p: { ...acceptance, invited_email: acceptance.invited_email.trim().toLowerCase(), plan: acceptance.plan.trim().toLowerCase() },
  })) as AcceptedInvite;
  if (!res?.referral_id || !res.subscription_metadata) throw new Error("accept_referral_invite returned no referral");
  return res;
}
