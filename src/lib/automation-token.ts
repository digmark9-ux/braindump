/**
 * Signed stateless automation token helper.
 * Allows BrainDump to run generated automations on serverless hosts (like Vercel)
 * even when no persistent database (e.g. SQLite) is available, while ensuring
 * /api/run only executes code that /api/automate actually signed for that user.
 */

import crypto from "crypto";

export interface AutomationTokenPayload {
  userId: string;
  code: string;
  iat: number;
}

const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function getSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("NEXTAUTH_SECRET is not configured in environment variables.");
  }
  return secret;
}

function sign(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

export function createAutomationToken(userId: string, code: string): string {
  const payload: AutomationTokenPayload = {
    userId,
    code,
    iat: Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = sign(encoded, getSecret());
  return `${encoded}.${signature}`;
}

export function verifyAutomationToken(
  token: string,
  expectedUserId: string
): AutomationTokenPayload {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new Error("Invalid automation token format.");
  }

  const [encoded, providedSig] = parts;
  const expectedSig = sign(encoded, getSecret());

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new Error("Invalid automation token signature.");
  }

  const payload = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8")
  ) as AutomationTokenPayload;

  if (payload.userId !== expectedUserId) {
    throw new Error("Automation token does not belong to the signed-in user.");
  }

  if (Date.now() - payload.iat > MAX_TOKEN_AGE_MS) {
    throw new Error("Automation token expired. Please rebuild the automation.");
  }

  return payload;
}
