/**
 * /api/examples — Manage PromptExample records for dynamic few-shot learning.
 * POST   — promote/create a sanitized example
 * PATCH  — toggle approved flag
 * DELETE — delete an example by ?id=...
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
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured yet." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const prompt = sanitizePromptText(body.prompt || "");
    const bp =
      typeof body.blueprint === "string"
        ? sanitizeBlueprintForLearning(JSON.parse(body.blueprint))
        : sanitizeBlueprintForLearning(body.blueprint);

    if (!prompt || !bp) {
      return NextResponse.json(
        { error: "Valid prompt and blueprint are required." },
        { status: 400 }
      );
    }

    const mode = body.mode === "automation" ? "automation" : "task";
    const approved = Boolean(body.approved);
    const created = await prisma.promptExample.create({
      data: {
        createdBy: session.userId,
        prompt,
        mode,
        blueprint: JSON.stringify(bp),
        tags: extractKeywords(prompt).slice(0, 8).join(" "),
        approved,
      },
    });

    return NextResponse.json({ ok: true, example: created });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to save example.", details: message },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured yet." },
      { status: 503 }
    );
  }

  try {
    const { id, approved } = await req.json();
    if (!id || typeof approved !== "boolean") {
      return NextResponse.json({ error: "Missing id or approved boolean." }, { status: 400 });
    }

    const admin = isGlobalAdmin(session.user?.email);
    const updated = await prisma.promptExample.updateMany({
      where: admin ? { id } : { id, createdBy: session.userId },
      data: { approved },
    });

    if (updated.count === 0) {
      return NextResponse.json({ error: "Example not found or unauthorized." }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to update example.", details: message },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured yet." },
      { status: 503 }
    );
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  try {
    const admin = isGlobalAdmin(session.user?.email);
    await prisma.promptExample.deleteMany({
      where: admin ? { id } : { id, createdBy: session.userId },
    });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to delete example.", details: message },
      { status: 500 }
    );
  }
}
