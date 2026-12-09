import { SIGNALS } from "./signals/index.js";
import {
  EMPTY_VERIFICATION,
  type Classification,
  type Decision,
  type ReferralRecord,
  type Signal,
  type SignalHit,
  type Strength,
  type VerificationContext,
} from "./types.js";

/** The only place strength turns into a decision. Weak and informational signals never do. */
export const DECISION_FOR_STRENGTH: Record<Strength, Decision | null> = {
  strong: "DENY",
  supporting: "HOLD",
  weak: null,
  informational: null,
};

function detect(record: ReferralRecord, s: Signal, ctx: VerificationContext): SignalHit | null {
  const evidence = s.detect(record);
  if (!evidence.length) return null;
  const hit: SignalHit = { signalId: s.id, title: s.title, strength: s.strength, evidence, verification: "confirmed" };
  if (s.verification) {
    hit.verification = s.verification.status(record, ctx);
    if (hit.verification !== "confirmed") hit.check = `${s.verification.check}: ${s.verification.subject(record)}`;
  }
  return hit;
}

export function classify(
  record: ReferralRecord,
  signals: readonly Signal[] = SIGNALS,
  ctx: VerificationContext = EMPTY_VERIFICATION,
): Classification {
  const hits = signals.map((s) => detect(record, s, ctx)).filter((h): h is SignalHit => h !== null);

  // A refuted signal is a data error, not evidence. A pending one can hold, never deny.
  const counted = hits.filter((h) => h.verification !== "refuted");
  const titles = (pred: (h: SignalHit) => boolean) => counted.filter(pred).map((h) => h.title);
  const strong = titles((h) => h.strength === "strong" && h.verification === "confirmed");
  const pendingStrong = titles((h) => h.strength === "strong" && h.verification === "pending");
  const supporting = titles((h) => h.strength === "supporting");

  const dataIssues = hits
    .filter((h) => h.verification === "refuted")
    .map((h) => `${h.title}: export contradicted by verification (${h.check})`);

  let decision: Decision = "APPROVE";
  let reason = "No strong or supporting self-referral signal.";
  if (strong.length) {
    decision = "DENY";
    reason = `Automatic denial: ${strong.join("; ")}.`;
  } else if (pendingStrong.length || supporting.length) {
    decision = "HOLD";
    const parts = [
      ...pendingStrong.map((t) => `${t} (DENY once verified)`),
      ...supporting,
    ];
    reason = `Manual review: ${parts.join("; ")}.`;
  }
  // Only list checks that could still change the outcome: once denied, they cannot.
  const pendingChecks = decision === "DENY"
    ? []
    : counted.filter((h) => h.verification === "pending").map((h) => h.check!);
  return { referralId: record.referral_id, decision, reason, hits, pendingChecks, dataIssues };
}

export function classifyAll(
  records: readonly ReferralRecord[],
  signals: readonly Signal[] = SIGNALS,
  ctx: VerificationContext = EMPTY_VERIFICATION,
): Classification[] {
  return records.map((r) => classify(r, signals, ctx));
}
