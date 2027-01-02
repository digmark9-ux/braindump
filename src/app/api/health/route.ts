/**
 * GET /api/health
 * ───────────────
 * Safe deployment readiness check for testers/admins.
 * Exposes booleans only — never secrets, tokens, or connection strings.
 */

import { NextResponse } from "next/server";
import {
  isGoogleAuthConfigured,
  isMicrosoftAuthConfigured,
} from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasSecret = Boolean(process.env.NEXTAUTH_SECRET?.trim());
  const googleAuthConfigured = isGoogleAuthConfigured();
  const microsoftAuthConfigured = isMicrosoftAuthConfigured();

  const checks = {
    authConfigured: (googleAuthConfigured || microsoftAuthConfigured) && hasSecret,
    googleAuthConfigured,
    microsoftAuthConfigured,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    dbConfigured: Boolean(process.env.DATABASE_URL?.trim()),
    cronConfigured: Boolean(process.env.CRON_SECRET?.trim()),
    adminConfigured: Boolean(process.env.ADMIN_EMAILS?.trim()),
  };

  const coreReady = checks.authConfigured && checks.geminiConfigured;

  return NextResponse.json(
    {
      ok: coreReady,
      mode: checks.dbConfigured ? "persistent" : "stateless_local",
      checks,
    },
    { status: coreReady ? 200 : 503 }
  );
}
