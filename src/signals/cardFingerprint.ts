import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/** Same payment card on both accounts: the referrer paid for the "new" customer. */
export const cardFingerprintMatch: Signal = {
  id: "card-fingerprint-match",
  title: "Same card fingerprint",
  strength: "strong",
  ruleDoc: "rules/01-card-fingerprint-match.md",
  detect: (r) => exactMatch(r, "referrer_card_fingerprint", "invited_card_fingerprint"),
};
