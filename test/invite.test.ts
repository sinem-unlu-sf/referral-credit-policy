import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptInvite,
  acceptanceProblems,
  createInvite,
  inviteUrl,
  parseInviteCode,
  subscriptionMetadata,
  type Rpc,
} from "../src/invite.js";
import { ineligibility, metadataMismatches, referralMetadata, type StripeEvent, type StripeInvoice } from "../src/webhook.js";
import { readFileSync } from "node:fs";
import { byId } from "./fixtures.js";

const code = "0123456789abcdef01234567"; // test value
const accept = { invited_user_id: "U-T1", invited_email: "New.User@Example.com", invited_workspace_id: "WS-T1", plan: "Plus" };

test("invite link carries the code as ?ref=", () => {
  assert.equal(inviteUrl("https://app.example/signup", code), `https://app.example/signup?ref=${code}`);
  assert.equal(inviteUrl("https://app.example/signup?utm=x", code), `https://app.example/signup?utm=x&ref=${code}`);
});

test("invite links must be https (localhost allowed for development)", () => {
  assert.throws(() => inviteUrl("http://app.example/signup", code), /https/);
  assert.doesNotThrow(() => inviteUrl("http://localhost:3000/signup", code));
});

test("parseInviteCode accepts a link or a bare code, rejects anything else", () => {
  assert.equal(parseInviteCode(`https://app.example/signup?ref=${code}`), code);
  assert.equal(parseInviteCode(` ${code} `), code);
  assert.equal(parseInviteCode("https://app.example/signup?ref=short"), null);
  assert.equal(parseInviteCode("REF-00001"), null);
  assert.equal(parseInviteCode("not a url"), null);
});

test("acceptance requires user, workspace, plan and a valid email", () => {
  assert.deepEqual(acceptanceProblems(accept), []);
  assert.equal(acceptanceProblems({ invited_user_id: "", invited_email: "x", invited_workspace_id: "", plan: "" }).length, 4);
});

test("createInvite calls create_referral_invite and builds the link", async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const rpc: Rpc = async (fn, args) => { calls.push([fn, args]); return { code }; };
  const res = await createInvite(rpc, { referrer_user_id: "U-110001" }, "https://app.example/signup");
  assert.equal(calls[0]?.[0], "create_referral_invite");
  assert.equal(res.url, `https://app.example/signup?ref=${code}`);
  await assert.rejects(createInvite(rpc, { referrer_user_id: " " }, "https://app.example/"), /required/);
});

test("acceptInvite sends a normalised acceptance and returns the referral", async () => {
  let sent: Record<string, unknown> = {};
  const rpc: Rpc = async (_fn, args) => {
    sent = args;
    return { referral_id: "REF-T", created: true, subscription_metadata: { referral_id: "REF-T", referrer_user_id: "U-110001", invited_workspace_id: "WS-T1", plan: "plus" } };
  };
  const res = await acceptInvite(rpc, `https://app.example/signup?ref=${code}`, accept);
  assert.equal(sent.p_code, code);
  assert.deepEqual(sent.p, { ...accept, invited_email: "new.user@example.com", plan: "plus" });
  assert.equal(res.referral_id, "REF-T");
  await assert.rejects(acceptInvite(rpc, "nonsense", accept), /not an invite/);
});

test("the metadata an invite produces is exactly what the webhook accepts", () => {
  const stored = byId("REF-00001");
  const meta = subscriptionMetadata(stored);
  assert.deepEqual(metadataMismatches(meta, stored), []);

  // Put it on an invoice the way Stripe does and run the webhook's own checks.
  const sample = JSON.parse(readFileSync("test/fixtures/invoice-paid.json", "utf8")).event as StripeEvent;
  const inv = sample.data.object as StripeInvoice;
  inv.subscription_details = { metadata: meta };
  assert.equal(ineligibility(sample, false), null);
  assert.deepEqual(referralMetadata(inv), meta);
});
