/**
 * npm run invite -- create <referrer_user_id> [--from-referral REF-xxxxx] [--expires 2027-01-31]
 * npm run invite -- accept <link-or-code> --user U-1 --email a@b.co --workspace WS-1 --plan plus [--ip ..] [--device ..]
 *
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (.env.local). INVITE_BASE_URL (your signup page)
 * turns the code into a link; without it only the code is printed.
 */
import { createClient } from "@supabase/supabase-js";
import { acceptInvite, createInvite, type InviteReferrer } from "./invite.js";

const [cmd, first, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set (run with --env-file=.env.local)`);
  return v;
};

async function main() {
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };

  if (cmd === "create" && first) {
    const referrer: InviteReferrer = { referrer_user_id: first };
    const from = flag("from-referral");
    if (from) {
      // Copy the referrer's details from an existing referral of theirs.
      const { data, error } = await db.from("referrals").select("*").eq("referral_id", from).maybeSingle();
      if (error || !data) throw new Error(`referral ${from} not found`);
      if (data.referrer_user_id !== first) throw new Error(`${from} belongs to ${data.referrer_user_id}, not ${first}`);
      Object.assign(referrer, {
        referrer_email: data.referrer_email, referrer_workspace_id: data.referrer_workspace_id,
        referrer_stripe_customer_id: data.referrer_stripe_customer_id, referrer_card_fingerprint: data.referrer_card_fingerprint,
        referrer_signup_ip: data.referrer_signup_ip, referrer_device_id: data.referrer_device_id,
      });
    }
    const expires = flag("expires");
    if (expires) referrer.expires_at = new Date(expires).toISOString();
    const base = process.env.INVITE_BASE_URL;
    const { code, url } = await createInvite(rpc, referrer, base ?? "https://invite.invalid/");
    console.log(base ? url : `code: ${code}  (set INVITE_BASE_URL to get a link)`);
    return;
  }

  if (cmd === "accept" && first) {
    const res = await acceptInvite(rpc, first, {
      invited_user_id: flag("user") ?? "", invited_email: flag("email") ?? "",
      invited_workspace_id: flag("workspace") ?? "", plan: flag("plan") ?? "",
      ...(flag("ip") ? { invited_signup_ip: flag("ip")! } : {}),
      ...(flag("device") ? { invited_device_id: flag("device")! } : {}),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.error("Usage:\n  npm run invite -- create <referrer_user_id> [--from-referral REF-x] [--expires YYYY-MM-DD]\n  npm run invite -- accept <link-or-code> --user <id> --email <email> --workspace <id> --plan <plan>");
  process.exit(1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
