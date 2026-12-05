import { createHmac, timingSafeEqual } from "node:crypto";

// Signing secret — strictly server-side env (never NEXT_PUBLIC_*).
function getSecret(): string {
  return (
    process.env.HOST_TOKEN_SECRET ||
    process.env.ILMU_API_KEY ||
    "lauksiapa-local-dev-host-secret"
  );
}

// Stateless host token: HMAC over the bill id, issued only at creation.
export function createHostToken(billId: string): string {
  return createHmac("sha256", getSecret()).update(`lauksiapa:host:${billId}`).digest("base64url");
}

export function verifyHostToken(billId: string, token: string | null | undefined): boolean {
  if (!token) return false;
  const expected = createHostToken(billId);
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
