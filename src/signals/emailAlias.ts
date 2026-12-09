import type { Signal } from "../types.js";
import { localPart, nameTokens } from "./helpers.js";

/**
 * Invited email reuses the referrer's whole local part plus a suffix,
 * e.g. liam.patel -> liam.patel.alt150012. Weak: people do share names.
 */
export const emailAliasPattern: Signal = {
  id: "email-alias-pattern",
  title: "Invited email extends the referrer's email name",
  strength: "weak",
  ruleDoc: "rules/06-email-alias-pattern.md",
  detect: (r) => {
    const referrer = localPart(r.referrer_email);
    const invited = nameTokens(r.invited_email).join(".");
    if (!referrer || !invited.startsWith(referrer + ".")) return [];
    return [{
      referrerField: "referrer_email",
      invitedField: "invited_email",
      referrerValue: r.referrer_email,
      invitedValue: r.invited_email,
    }];
  },
};
