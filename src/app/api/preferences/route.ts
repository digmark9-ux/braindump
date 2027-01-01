/**
 * GET /api/preferences — fetch signed-in user's saved preferences from Postgres
 * PUT /api/preferences — save signed-in user's preferences to Postgres
 *
 * Gracefully falls back with { persisted: false } when DATABASE_URL is absent.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sanitizePreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ persisted: false, preferences: null });
  }

  try {
    const row = await prisma.userPreference.findUnique({
      where: { userId: session.userId },
    });
    if (!row) {
      return NextResponse.json({ persisted: true, preferences: null });
    }

    let learnedNotes: string[] = [];
    try {
      const parsed = JSON.parse(row.learnedNotes);
      if (Array.isArray(parsed)) learnedNotes = parsed;
    } catch {
      learnedNotes = [];
    }

    return NextResponse.json({
      persisted: true,
      preferences: sanitizePreferences({
        usageMode: row.usageMode,
        workFocus: row.workFocus,
        onboardingComplete: row.onboardingComplete,
        replyTone: row.replyTone,
        signOff: row.signOff,
        newsletterDefault: row.newsletterDefault,
        customNotes: row.customNotes,
        timezone: row.timezone,
        learnedNotes,
      }),
    });
  } catch (dbErr) {
    console.warn("[preferences] GET DB error:", dbErr);
    return NextResponse.json({ persisted: false, preferences: null });
  }
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const prefs = sanitizePreferences(body.preferences ?? body);

  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ ok: true, persisted: false, preferences: prefs });
  }

  try {
    await prisma.user.upsert({
      where: { id: session.userId },
      update: {
        email: session.user?.email ?? undefined,
        name: session.user?.name ?? undefined,
        image: session.user?.image ?? undefined,
      },
      create: {
        id: session.userId,
        email: session.user?.email ?? null,
        name: session.user?.name ?? null,
        image: session.user?.image ?? null,
      },
    });

    await prisma.userPreference.upsert({
      where: { userId: session.userId },
      update: {
        usageMode: prefs.usageMode,
        workFocus: prefs.workFocus,
        onboardingComplete: prefs.onboardingComplete,
        replyTone: prefs.replyTone,
        signOff: prefs.signOff,
        newsletterDefault: prefs.newsletterDefault,
        customNotes: prefs.customNotes,
        timezone: prefs.timezone,
        learnedNotes: JSON.stringify(prefs.learnedNotes),
      },
      create: {
        userId: session.userId,
        usageMode: prefs.usageMode,
        workFocus: prefs.workFocus,
        onboardingComplete: prefs.onboardingComplete,
        replyTone: prefs.replyTone,
        signOff: prefs.signOff,
        newsletterDefault: prefs.newsletterDefault,
        customNotes: prefs.customNotes,
        timezone: prefs.timezone,
        learnedNotes: JSON.stringify(prefs.learnedNotes),
      },
    });

    return NextResponse.json({ ok: true, persisted: true, preferences: prefs });
  } catch (dbErr) {
    console.warn("[preferences] PUT DB error:", dbErr);
    return NextResponse.json({ ok: true, persisted: false, preferences: prefs });
  }
}
