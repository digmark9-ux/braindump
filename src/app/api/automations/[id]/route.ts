/**
 * PATCH /api/automations/[id]
 * ─────────────────────────────
 * Pause or resume a scheduled Automation (status: "active" | "paused"),
 * recomputing nextRunAt in the owner's saved timezone when resumed.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeNextRunAt } from "@/lib/schedule";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const id = context.params.id;
  const { status } = await req.json().catch(() => ({}));
  if (status !== "active" && status !== "paused") {
    return NextResponse.json(
      { error: "Status must be 'active' or 'paused'." },
      { status: 400 }
    );
  }

  if (!process.env.DATABASE_URL || id.startsWith("temp-")) {
    return NextResponse.json({
      ok: true,
      persisted: false,
      status,
      nextRunAt: null,
    });
  }

  try {
    const existing = await prisma.automation.findFirst({
      where: { id, userId: session.userId },
      include: { user: { include: { preference: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    }

    const tz = existing.user.preference?.timezone || "UTC";
    const nextRunAt =
      status === "active" && existing.schedule
        ? computeNextRunAt(existing.schedule, new Date(), tz)
        : null;

    await prisma.automation.update({
      where: { id: existing.id },
      data: {
        status,
        nextRunAt,
      },
    });

    return NextResponse.json({
      ok: true,
      persisted: true,
      status,
      nextRunAt: nextRunAt?.toISOString() ?? null,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to update automation status.", details: message },
      { status: 500 }
    );
  }
}
