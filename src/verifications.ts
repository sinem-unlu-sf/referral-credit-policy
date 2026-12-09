import { existsSync, readFileSync } from "node:fs";
import { EMPTY_VERIFICATION, type VerificationContext } from "./types.js";

export const DEFAULT_VERIFICATIONS_PATH = "data/verifications.json";

/** Load confirmed facts. A missing file means nothing has been verified yet. */
export function loadVerifications(path: string = DEFAULT_VERIFICATIONS_PATH): VerificationContext {
  if (!existsSync(path)) return EMPTY_VERIFICATION;
  const raw = JSON.parse(readFileSync(path, "utf8")) as { invoiceCustomers?: unknown };
  const map = raw.invoiceCustomers ?? {};
  if (typeof map !== "object" || map === null || Array.isArray(map)) {
    throw new Error(`${path}: invoiceCustomers must be an object of invoice ID -> customer ID`);
  }
  for (const [invoice, customer] of Object.entries(map)) {
    if (typeof customer !== "string" || !invoice.startsWith("in_") || !customer.startsWith("cus_")) {
      throw new Error(`${path}: bad entry "${invoice}": "${String(customer)}"`);
    }
  }
  return { invoiceCustomers: map as Record<string, string> };
}
