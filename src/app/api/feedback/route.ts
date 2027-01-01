/**
 * POST /api/feedback — record sanitized tester feedback (👍/👎 + implicit signals)
 * GET  /api/feedback — list feedback & learned examples for /admin/feedback
 *
 * Scoped safely:
 * - If ADMIN_EMAILS is configured, allowlisted emails see global tester feedback.
 * - Otherwise, signed-in users only see their own rows.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isGlobalAdmin } from "@/lib/admin";
import {
  extractKeywords,
  sanitizeBlueprintForLearning,
  sanitizePromptText,
} from "@/lib/learning";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rating =
      body.rating === "up" || body.rating === "down" ? body.rating : undefined;
    const kind =
      typeof body.kind === "string" ? body.kind.slice(0, 40) : "workflow_result";

    if (!rating && kind === "workflow_result") {
      return NextResponse.json({ error: "Missing rating" }, { status: 400 });
    }

    const mode =
      body.mode === "task" || body.mode === "automation" ? body.mode : null;
    const title = typeof body.title === "string" ? body.title.slice(0, 120) : "";
    const note =
      typeof body.note === "string" ? sanitizePromptText(body.note).slice(0, 300) : "";
    const prompt =
      typeof body.prompt === "string" ? sanitizePromptText(body.prompt) : "";
    const sanitizedBp = body.blueprint
      ? sanitizeBlueprintForLearning(body.blueprint)
      : null;

    const entry = {
      ts: new Date().toISOString(),
      kind,
      rating: rating ?? null,
      mode,
      title,
      note,
      prompt,
      userHash: session.userId.slice(0, 8),
    };

    console.info("[braindump-feedback]", JSON.stringify(entry));

    let persisted = false;
    let feedbackId: string | undefined;
    let candidateExampleCreated = false;

    if (process.env.DATABASE_URL) {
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

        const row = await prisma.feedback.create({
          data: {
            userId: session.userId,
            kind,
            rating: rating ?? null,
            mode,
            title,
            prompt,
            note,
            blueprint: sanitizedBp ? JSON.stringify(sanitizedBp) : null,
          },
        });
        feedbackId = row.id;
        persisted = true;

        // Save a pending candidate PromptExample on explicit thumbs-up with blueprint
        if (rating === "up" && prompt && sanitizedBp) {
          await prisma.promptExample.create({
            data: {
              createdBy: session.userId,
              prompt,
              mode: mode ?? "task",
              blueprint: JSON.stringify(sanitizedBp),
              tags: extractKeywords(prompt).slice(0, 8).join(" "),
              approved: false,
            },
          });
          candidateExampleCreated = true;
        }
      } catch (dbErr) {
        console.warn("[feedback] DB unavailable, logged to stdout only:", dbErr);
      }
    }

    return NextResponse.json({
      ok: true,
      recorded: true,
      persisted,
      feedbackId,
      candidateExampleCreated,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: "Could not record feedback.", details: message },
      { status: 500 }
    );
  }
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const admin = isGlobalAdmin(session.user?.email);

  if (!process.env.DATABASE_URL) {
    return NextResponse.json({
      dbConnected: false,
      isGlobalAdmin: admin,
      stats: { total: 0, up: 0, down: 0, fixes: 0, approvedExamples: 0, pendingExamples: 0 },
      feedback: [],
      examples: [],
    });
  }

  try {
    const feedbackWhere = admin ? {} : { userId: session.userId };
    const exampleWhere = admin ? {} : { createdBy: session.userId };

    const [feedback, examples] = await Promise.all([
      prisma.feedback.findMany({
        where: feedbackWhere,
        orderBy: { createdAt: "desc" },
        take: 60,
        select: {
          id: true,
          kind: true,
          rating: true,
          mode: true,
          title: true,
          prompt: true,
          note: true,
          blueprint: true,
          createdAt: true,
        },
      }),
      prisma.promptExample.findMany({
        where: exampleWhere,
        orderBy: [{ approved: "desc" }, { usedCount: "desc" }, { createdAt: "desc" }],
        take: 60,
      }),
    ]);

    const up = feedback.filter((f) => f.rating === "up").length;
    const down = feedback.filter((f) => f.rating === "down").length;
    const fixes = feedback.filter((f) => f.kind === "fix_with_ai").length;
    const approvedExamples = examples.filter((e) => e.approved).length;
    const pendingExamples = examples.length - approvedExamples;

    return NextResponse.json({
      dbConnected: true,
      isGlobalAdmin: admin,
      stats: {
        total: feedback.length,
        up,
        down,
        fixes,
        approvedExamples,
        pendingExamples,
      },
      feedback,
      examples,
    });
  } catch (dbErr) {
    console.warn("[feedback] GET DB error:", dbErr);
    return NextResponse.json({
      dbConnected: false,
      isGlobalAdmin: admin,
      stats: { total: 0, up: 0, down: 0, fixes: 0, approvedExamples: 0, pendingExamples: 0 },
      feedback: [],
      examples: [],
    });
  }
}
