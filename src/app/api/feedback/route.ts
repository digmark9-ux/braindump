/**
 * POST /api/feedback
 * ──────────────────
 * Captures explicit tester feedback (👍/👎 + optional note) and implicit
 * learning signals (mode overrides, auto-fixes) in a sanitized format
 * (no email bodies or sensitive credentials logged).
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rating = body.rating === "up" || body.rating === "down" ? body.rating : undefined;
    const kind =
      typeof body.kind === "string" ? body.kind.slice(0, 40) : "workflow_result";

    if (!rating && kind === "workflow_result") {
      return NextResponse.json({ error: "Missing rating" }, { status: 400 });
    }

    const entry = {
      ts: new Date().toISOString(),
      kind,
      rating: rating ?? null,
      mode: body.mode === "task" || body.mode === "automation" ? body.mode : null,
      title: typeof body.title === "string" ? body.title.slice(0, 120) : "",
      note: typeof body.note === "string" ? body.note.trim().slice(0, 300) : "",
      prompt: typeof body.prompt === "string" ? body.prompt.trim().slice(0, 300) : "",
      // Intentionally omit raw email bodies/tokens for privacy
      userHash: session.userId.slice(0, 8),
    };

    // Structured log visible in Vercel logs today; will persist to Postgres in Step #2
    console.info("[braindump-feedback]", JSON.stringify(entry));

    return NextResponse.json({ ok: true, recorded: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: "Could not record feedback.", details: message },
      { status: 500 }
    );
  }
}
