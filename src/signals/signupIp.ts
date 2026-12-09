import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/** Same signup IP. Offices, campuses and households share IPs: recorded, never decisive. */
export const signupIpMatch: Signal = {
  id: "signup-ip-match",
  title: "Same signup IP",
  strength: "weak",
  ruleDoc: "rules/05-signup-ip-match.md",
  detect: (r) => exactMatch(r, "referrer_signup_ip", "invited_signup_ip"),
};
