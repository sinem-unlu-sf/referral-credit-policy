import type { Signal } from "../types.js";
import { nameTokens } from "./helpers.js";

/** Shared last name. Family members and strangers share surnames: never evidence on its own. */
export const sharedLastName: Signal = {
  id: "shared-last-name",
  title: "Same last name in email",
  strength: "informational",
  ruleDoc: "rules/07-shared-last-name.md",
  detect: (r) => {
    const a = nameTokens(r.referrer_email)[1];
    const b = nameTokens(r.invited_email)[1];
    if (!a || a !== b) return [];
    return [{
      referrerField: "referrer_email",
      invitedField: "invited_email",
      referrerValue: r.referrer_email,
      invitedValue: r.invited_email,
    }];
  },
};
