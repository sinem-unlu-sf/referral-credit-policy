import { SIGNALS } from "./signals/index.js";
import type { Classification, Decision, ReferralRecord, Signal, SignalHit, Strength } from "./types.js";

/** The only place strength turns into a decision. Weak and informational signals never do. */
export const DECISION_FOR_STRENGTH: Record<Strength, Decision | null> = {
  strong: "DENY",
  supporting: "HOLD",
  weak: null,
  informational: null,
};

export function classify(record: ReferralRecord, signals: readonly Signal[] = SIGNALS): Classification {
  const hits: SignalHit[] = [];
  for (const s of signals) {
    const evidence = s.detect(record);
    if (evidence.length) hits.push({ signalId: s.id, title: s.title, strength: s.strength, evidence });
  }
  const titles = (strength: Strength) => hits.filter((h) => h.strength === strength).map((h) => h.title);
  const strong = titles("strong");
  const supporting = titles("supporting");

  let decision: Decision = "APPROVE";
  let reason = "No strong or supporting self-referral signal.";
  if (strong.length) {
    decision = "DENY";
    reason = `Automatic denial: ${strong.join("; ")}.`;
  } else if (supporting.length) {
    decision = "HOLD";
    reason = `Manual review: ${supporting.join("; ")}.`;
  }
  return { referralId: record.referral_id, decision, reason, hits };
}

export function classifyAll(records: readonly ReferralRecord[], signals: readonly Signal[] = SIGNALS): Classification[] {
  return records.map((r) => classify(r, signals));
}
