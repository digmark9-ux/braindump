/**
 * POST /api/connections/disconnect
 * ────────────────────────────────
 * Unlinks a secondary connected workspace account (Google or Microsoft).
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import type { AuthProviderName } from "@/types/next-auth";
import {
  getConnectionCookieName,
  normalizeProviderName,
  removeProviderAccount,
} from "@/lib/connections";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const raw = body?.provider;
  if (raw !== "google" && raw !== "microsoft") {
    return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
  }
  const provider: AuthProviderName = raw;

  if (normalizeProviderName(session.primaryProvider) === provider) {
    return NextResponse.json(
      { error: "This is your primary sign-in account. Sign out to switch accounts." },
      { status: 400 }
    );
  }

  await removeProviderAccount(session.userId, provider);

  const res = NextResponse.json({ ok: true, disconnected: provider });
  res.cookies.set(getConnectionCookieName(provider), "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
