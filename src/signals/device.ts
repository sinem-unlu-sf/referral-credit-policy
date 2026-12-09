import type { Signal } from "../types.js";
import { exactMatch } from "./helpers.js";

/** Both accounts signed up from the same device. Shared devices are common: HOLD, never DENY. */
export const deviceMatch: Signal = {
  id: "device-match",
  title: "Same device ID",
  strength: "supporting",
  ruleDoc: "rules/04-device-match.md",
  detect: (r) => exactMatch(r, "referrer_device_id", "invited_device_id"),
};
