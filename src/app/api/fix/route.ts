/**
 * POST /api/fix
 * ─────────────
 * Self-healing endpoint: takes a failing automation's blueprint, code, and
 * error message, asks Gemini to repair the plain JS script, re-signs the
 * execution token, and updates the DB if persisted.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generate } from "@/lib/gemini";
import { createAutomationToken } from "@/lib/automation-token";
import { CODEGEN_SYSTEM_PROMPT } from "@/lib/prompts/codegen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { automationId, blueprint, code, errorMessage } = await req.json();

    if (!code || !errorMessage) {
      return NextResponse.json(
        { error: "Missing code or error message to fix." },
        { status: 400 }
      );
    }

    const fixPrompt = [
      "The following BrainDump JavaScript automation failed at runtime.",
      "Fix the bug while preserving the original intent.",
      "",
      ...(blueprint
        ? ["Blueprint:", JSON.stringify(blueprint, null, 2), ""]
        : []),
      "Current code:",
      String(code),
      "",
      "Error message:",
      String(errorMessage),
      "",
      "Return ONLY the fixed plain JavaScript runAutomation(context) function with no markdown fences and no TypeScript types.",
    ].join("\n");

    const fixedRaw = await generate(fixPrompt, {
      systemInstruction: CODEGEN_SYSTEM_PROMPT,
    });

    const fixedCode = fixedRaw
      .trim()
      .replace(/^```(?:javascript|js|typescript|ts)?\s*\n?/i, "")
      .replace(/\n?```\s*$/i, "")
      .trim();

    if (!fixedCode) {
      throw new Error("Gemini returned empty fixed code.");
    }

    const token = createAutomationToken(session.userId, fixedCode);

    if (process.env.DATABASE_URL) {
      try {
        if (automationId && !String(automationId).startsWith("temp-")) {
          await prisma.automation.updateMany({
            where: { id: automationId, userId: session.userId },
            data: { code: fixedCode, status: "draft", lastError: null },
          });
        }
        await prisma.feedback.create({
          data: {
            userId: session.userId,
            kind: "fix_with_ai",
            rating: "down",
            mode:
              blueprint?.mode === "automation"
                ? "automation"
                : blueprint?.mode === "task"
                ? "task"
                : null,
            title: typeof blueprint?.title === "string" ? blueprint.title.slice(0, 120) : "",
            note: String(errorMessage).slice(0, 300),
            blueprint: blueprint ? JSON.stringify(blueprint) : null,
          },
        });
      } catch (dbError) {
        console.warn("[fix] Failed to persist repaired code/signal:", dbError);
      }
    }

    return NextResponse.json({
      code: fixedCode,
      token,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Fix error:", error);
    return NextResponse.json(
      {
        error: "Could not automatically fix the automation.",
        details: message,
      },
      { status: 500 }
    );
  }
}
