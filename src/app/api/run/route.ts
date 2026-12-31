/**
 * POST /api/run
 * ─────────────
 * Executes an approved automation.
 *
 * Two modes:
 * - dryRun: true  → runs with fake data, returns preview
 * - dryRun: false → runs with real access token against user's account
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildContext } from "@/lib/connectors";
import { executeScript } from "@/lib/sandbox/execute";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId || !(session as any).accessToken) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { automationId, dryRun = false, params = {} } = await req.json();
    if (!automationId) {
      return NextResponse.json(
        { error: "Missing automation ID" },
        { status: 400 }
      );
    }

    // Fetch the automation
    const automation = await prisma.automation.findFirst({
      where: { id: automationId, userId: session.userId as string },
    });

    if (!automation) {
      return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    }

    // Build the execution context
    const context = buildContext((session as any).accessToken, params, dryRun);

    // Execute the script
    const startTime = Date.now();
    const result = await executeScript(automation.code, context);
    const durationMs = Date.now() - startTime;

    // Log the run
    const run = await prisma.run.create({
      data: {
        automationId: automation.id,
        status: dryRun ? "dry_run" : result.success ? "success" : "error",
        output: JSON.stringify(result),
        error: result.success ? null : result.message,
        durationMs,
      },
    });

    // Update automation status
    await prisma.automation.update({
      where: { id: automation.id },
      data: {
        lastRunAt: new Date(),
        lastError: result.success ? null : result.message,
        status: dryRun ? automation.status : result.success ? "active" : "error",
      },
    });

    return NextResponse.json({
      runId: run.id,
      ...result,
      durationMs,
      dryRun,
    });
  } catch (error: any) {
    console.error("Run error:", error);
    return NextResponse.json(
      { error: "Execution failed", details: error.message },
      { status: 500 }
    );
  }
}
