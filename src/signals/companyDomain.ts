import type { Signal } from "../types.js";
import { PUBLIC_EMAIL_DOMAINS, domainOf } from "./helpers.js";

/** Same company domain: inviting a colleague is the intended use of referrals. */
export const sameCompanyDomain: Signal = {
  id: "same-company-domain",
  title: "Same company email domain",
  strength: "informational",
  ruleDoc: "rules/08-same-company-domain.md",
  detect: (r) => {
    const a = domainOf(r.referrer_email);
    const b = (r.invited_email_domain || domainOf(r.invited_email)).toLowerCase();
    if (!a || a !== b || PUBLIC_EMAIL_DOMAINS.has(a)) return [];
    return [{
      referrerField: "referrer_email",
      invitedField: "invited_email_domain",
      referrerValue: r.referrer_email,
      invitedValue: r.invited_email_domain,
    }];
  },
};
