/**
 * Stripe webhook signature check (scheme v1: HMAC-SHA256 over `${t}.${payload}`).
 * Web Crypto only, so it runs unchanged in Node and in Supabase Edge Functions (Deno).
 * https://docs.stripe.com/webhooks#verify-manually
 */
export const DEFAULT_TOLERANCE_SECONDS = 300;

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signPayload(payload: string, secret: string, timestamp: number): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${payload}`)));
}

/** Throws unless `header` carries a valid v1 signature of `payload`, signed within the tolerance. */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  opts: { toleranceSeconds?: number; nowSeconds?: number } = {},
): Promise<void> {
  if (!header) throw new Error("missing Stripe-Signature header");
  if (!secret) throw new Error("webhook secret not configured");
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const v1 = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !v1.length) throw new Error("malformed Stripe-Signature header");
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS)) throw new Error("signature timestamp outside tolerance");
  const expected = await signPayload(payload, secret, t);
  if (!v1.some((sig) => safeEqual(sig, expected))) throw new Error("invalid signature");
}
