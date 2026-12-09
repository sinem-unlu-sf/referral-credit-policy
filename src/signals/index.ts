import type { Signal } from "../types.js";
import { cardFingerprintMatch } from "./cardFingerprint.js";
import { stripeCustomerMatch } from "./stripeCustomer.js";
import { billingEmailIsReferrer } from "./billingEmail.js";
import { deviceMatch } from "./device.js";
import { signupIpMatch } from "./signupIp.js";
import { emailAliasPattern } from "./emailAlias.js";
import { sharedLastName } from "./lastName.js";
import { sameCompanyDomain } from "./companyDomain.js";

/** To add a signal: write a file in this folder, add it here, document it in rules/. */
export const SIGNALS: readonly Signal[] = [
  cardFingerprintMatch,
  stripeCustomerMatch,
  billingEmailIsReferrer,
  deviceMatch,
  signupIpMatch,
  emailAliasPattern,
  sharedLastName,
  sameCompanyDomain,
];
