import type { Evidence, ReferralRecord } from "../types.js";

/** Evidence if a referrer field exactly equals an invited field (case-insensitive, trimmed). */
export function exactMatch(
  r: ReferralRecord,
  referrerField: keyof ReferralRecord,
  invitedField: keyof ReferralRecord,
): Evidence[] {
  const a = r[referrerField];
  const b = r[invitedField];
  if (!a || !b || a.trim().toLowerCase() !== b.trim().toLowerCase()) return [];
  return [{ referrerField, invitedField, referrerValue: a, invitedValue: b }];
}

/** Consumer mailbox providers: sharing one of these says nothing about the people. */
export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com",
  "live.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
]);

export function localPart(email: string): string {
  return (email.split("@")[0] ?? "").toLowerCase();
}

export function domainOf(email: string): string {
  return (email.split("@")[1] ?? "").toLowerCase();
}

/** "caleb.turner150004" -> ["caleb", "turner"]: drop the trailing digits, split on dots. */
export function nameTokens(email: string): string[] {
  return localPart(email).replace(/\d+$/, "").split(".").filter(Boolean);
}
