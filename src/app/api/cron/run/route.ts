/**
 * GET /api/cron/run
 * ─────────────────
 * Background scheduler endpoint triggered by Vercel Cron (or Upstash QStash /
 * cron-job.org). Protected by `Authorization: Bearer <CRON_SECRET>`.
 *
 * Finds active scheduled Automations whose `nextRunAt <= now`, decrypts the
 * owner's stored Google refresh token, mints a fresh access token, executes
 * the workflow, logs the Run, and advances `nextRunAt`.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { computeNextRunAt } from "@/lib/schedule";
import { buildMultiContext, TraceCollector } from "@/lib/connectors";
import { resolveCronConnections } from "@/lib/connections";
import { executeScript } from "@/lib/sandbox/execute";
import { sanitizePreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_JOBS_PER_TICK = 10;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured." },
      { status: 503 }
    );
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!process.env.DATABASE_URL) {
    return NextResponse.json({
      ok: true,
      dbConnected: false,
      checked: 0,
      executed: 0,
      succeeded: 0,
      failed: 0,
      skipped: 0,
    });
  }

  const now = new Date();
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;

  try {
    const due = await prisma.automation.findMany({
      where: {
        status: "active",
        schedule: { not: null },
        nextRunAt: { lte: now },
      },
      orderBy: { nextRunAt: "asc" },
      take: MAX_JOBS_PER_TICK,
      include: {
        user: {
          include: {
            preference: true,
            accounts: {
              select: {
                id: true,
                provider: true,
                refresh_token: true,
                token_type: true,
              },
            },
          },
        },
      },
    });

    for (const automation of due) {
      const tz = automation.user.preference?.timezone || "UTC";
      const nextRunAt = automation.schedule
        ? computeNextRunAt(automation.schedule, now, tz)
        : null;

      try {
        const connections = await resolveCronConnections(automation.user);
        if (!connections.google && !connections.microsoft) {
          skipped += 1;
          await prisma.automation.update({
            where: { id: automation.id },
            data: {
              lastError:
                "Missing stored Google or Microsoft refresh token. User needs to sign in again.",
              nextRunAt,
            },
          });
          continue;
        }

        let learnedNotes: string[] = [];
        try {
          const rawNotes = automation.user.preference?.learnedNotes;
          if (rawNotes) learnedNotes = JSON.parse(rawNotes);
        } catch {
          learnedNotes = [];
        }

        const prefs = sanitizePreferences({
          replyTone: automation.user.preference?.replyTone,
          signOff: automation.user.preference?.signOff,
          newsletterDefault: automation.user.preference?.newsletterDefault,
          customNotes: automation.user.preference?.customNotes,
          timezone: tz,
          learnedNotes,
        });

        const params: Record<string, string> = {};
        if (automation.user.email) {
          params.user_email = automation.user.email;
        }

        const trace = new TraceCollector();
        const ctx = buildMultiContext(connections, params, false, trace, prefs);

        const start = Date.now();
        const result = await executeScript(automation.code, ctx);
        const durationMs = Date.now() - start;

        await prisma.run.create({
          data: {
            automationId: automation.id,
            status: result.success ? "success" : "error",
            output: JSON.stringify({ ...result, trace: trace.getSteps() }),
            error: result.success ? null : result.message,
            durationMs,
          },
        });

        await prisma.automation.update({
          where: { id: automation.id },
          data: {
            lastRunAt: new Date(),
            lastError: result.success ? null : result.message,
            status: result.success ? "active" : "error",
            nextRunAt,
          },
        });

        if (result.success) succeeded += 1;
        else failed += 1;
      } catch (jobErr: unknown) {
        failed += 1;
        const message = jobErr instanceof Error ? jobErr.message : String(jobErr);
        console.error(`[cron] Automation ${automation.id} failed:`, message);
        await prisma.automation.update({
          where: { id: automation.id },
          data: {
            lastRunAt: new Date(),
            lastError: message.slice(0, 400),
            status: "error",
            nextRunAt,
          },
        });
      }
    }

    return NextResponse.json({
      ok: true,
      dbConnected: true,
      checked: due.length,
      executed: succeeded + failed,
      succeeded,
      failed,
      skipped,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cron] Fatal error:", message);
    return NextResponse.json(
      { error: "Cron execution failed", details: message },
      { status: 500 }
    );
  }
}
