/**
 * GET /api/automations  — list saved automations (when DB is configured)
 * DELETE /api/automations?id=... — delete a saved automation
 *
 * Gracefully returns an empty list on database-free serverless deployments
 * so the client can seamlessly manage automations in localStorage.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createAutomationToken } from "@/lib/automation-token";
import { inferExecutionMode } from "@/lib/prompts/blueprint";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ automations: [], persisted: false });
  }

  try {
    const rows = await prisma.automation.findMany({
      where: { userId: session.userId },
      orderBy: { updatedAt: "desc" },
      take: 50,
      include: {
        _count: { select: { runs: true } },
      },
    });

    const automations = rows.map((row) => {
      let blueprint: any = { title: "Automation", description: row.input, trigger: { type: "manual" }, actions: [] };
      try {
        blueprint = JSON.parse(row.blueprint);
      } catch {
        // leave fallback blueprint
      }
      return {
        id: row.id,
        token: createAutomationToken(session.userId!, row.code),
        persisted: true,
        mode: inferExecutionMode(blueprint),
        title: blueprint.title || "Untitled",
        description: blueprint.description || row.input,
        blueprint,
        code: row.code,
        status: row.status,
        schedule: row.schedule ?? null,
        scheduleLabel: row.scheduleLabel ?? null,
        nextRunAt: row.nextRunAt?.toISOString() ?? null,
        lastRunAt: row.lastRunAt?.toISOString() ?? null,
        lastError: row.lastError ?? null,
        runCount: row._count.runs,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return NextResponse.json({ automations, persisted: true });
  } catch (dbError) {
    console.warn("[automations] Database unavailable:", dbError);
    return NextResponse.json({ automations: [], persisted: false });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  if (!process.env.DATABASE_URL || id.startsWith("temp-")) {
    return NextResponse.json({ deleted: true, persisted: false });
  }

  try {
    await prisma.automation.deleteMany({
      where: { id, userId: session.userId },
    });
    return NextResponse.json({ deleted: true, persisted: true });
  } catch (dbError) {
    console.warn("[automations] Delete failed:", dbError);
    return NextResponse.json({ deleted: true, persisted: false });
  }
}
