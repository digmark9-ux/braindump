/**
 * GET /api/health
 * ───────────────
 * Safe deployment readiness check for testers/admins.
 * Exposes booleans only — never secrets, tokens, or connection strings.
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks = {
    authConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID &&
        process.env.GOOGLE_CLIENT_SECRET &&
        process.env.NEXTAUTH_SECRET
    ),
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
