/**
 * POST /api/automate
 * ──────────────────
 * The main "brain-dump" endpoint.
 *
 * Flow:
 * 1. Takes user's plain-English input
 * 2. Calls Gemini to generate a blueprint (or clarification question)
 * 3. If blueprint is generated, calls Gemini again to generate code
 * 4. Saves the automation (status: "draft")
 * 5. Returns the blueprint + generated code + dry-run preview
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generate, generateJSON } from "@/lib/gemini";
import { createAutomationToken } from "@/lib/automation-token";
import { getConnectionStatus } from "@/lib/connections";
import { buildPreferenceInstruction, sanitizePreferences } from "@/lib/preferences";
import {
  formatFeedbackGuidanceBlock,
  formatFewShotBlock,
  getFewShotExamples,
  getRecentFeedbackGuidance,
} from "@/lib/learning";
import { computeNextRunAt, isValidCron } from "@/lib/schedule";
import {
  BlueprintResponse,
  BLUEPRINT_SYSTEM_PROMPT,
  buildBlueprintPrompt,
  inferExecutionMode,
  type ExecutionMode,
} from "@/lib/prompts/blueprint";
import {
  CODEGEN_SYSTEM_PROMPT,
  buildCodegenPrompt,
} from "@/lib/prompts/codegen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    // 1. Auth check
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const {
      input,
      clarificationAnswer,
      previousBlueprint,
      refinement,
      preferredMode,
      preferences,
    } = await req.json();
    const prefBlock = buildPreferenceInstruction(sanitizePreferences(preferences));
    const validPreferredMode: ExecutionMode | undefined =
      preferredMode === "task" || preferredMode === "automation"
        ? preferredMode
        : undefined;
    const trimmedInput = typeof input === "string" ? input.trim() : "";
    const trimmedRefinement = typeof refinement === "string" ? refinement.trim() : "";

    if (!trimmedInput && !(previousBlueprint && trimmedRefinement)) {
      return NextResponse.json(
        { error: "Please describe what you want to do or automate." },
        { status: 400 }
      );
    }

    // 2. Generate blueprint (or refine an existing one / ask clarification)
    let fullPrompt: string;
    if (previousBlueprint && trimmedRefinement) {
      fullPrompt =
        `Here is the current blueprint:\n\n${JSON.stringify(previousBlueprint, null, 2)}\n\n` +
        `The user requested this change: "${trimmedRefinement}"\n\n` +
        `Update the blueprint accordingly (keeping or updating mode: "task" | "automation" as appropriate) and return the full updated blueprint JSON (or ask a clarifying question if the change is ambiguous).`;
    } else {
      fullPrompt = buildBlueprintPrompt(trimmedInput, validPreferredMode);
      if (clarificationAnswer) {
        fullPrompt += `\n\nThe user answered your clarification: "${clarificationAnswer}"\nNow create the blueprint based on this clarification.`;
      }
    }

    const effectiveInput =
      trimmedInput || `${previousBlueprint?.title ?? "Workflow"} — ${trimmedRefinement}`;

    // Retrieve winning few-shot examples, recent feedback, and connected providers
    const [fewShotExamples, feedbackItems, connStatus] = await Promise.all([
      getFewShotExamples(effectiveInput, 2),
      getRecentFeedbackGuidance(session.userId, 5),
      getConnectionStatus(session),
    ]);
    const fewShotBlock = formatFewShotBlock(fewShotExamples);
    const feedbackBlock = formatFeedbackGuidanceBlock(feedbackItems);

    const providerHintLines: string[] = ["## Connected Workspace Accounts"];
    providerHintLines.push(
      `- Google (gmail, google_calendar, google_sheets): ${connStatus.google.connected ? "CONNECTED" : "not connected"}`
    );
    providerHintLines.push(
      `- Microsoft (outlook_mail, outlook_calendar, excel): ${connStatus.microsoft.connected ? "CONNECTED" : "not connected"}`
    );
    if (connStatus.microsoft.connected && !connStatus.google.connected) {
      providerHintLines.push(
        "Default to outlook_mail, outlook_calendar, and excel unless the user explicitly asks for Google."
      );
    } else if (connStatus.google.connected && connStatus.microsoft.connected) {
      providerHintLines.push(
        "Both Google and Microsoft are connected — use whichever provider the user names, or combine BOTH when they ask for unified email/calendar/spreadsheet workflows."
      );
    } else {
      providerHintLines.push(
        "Default to gmail, google_calendar, and google_sheets unless the user explicitly asks for Outlook/Excel."
      );
    }

    const systemInstruction = [
      BLUEPRINT_SYSTEM_PROMPT,
      ...(fewShotBlock ? [fewShotBlock] : []),
      ...(feedbackBlock ? [feedbackBlock] : []),
      providerHintLines.join("\n"),
      `## User Context\n${prefBlock}`,
    ].join("\n\n");

    const deadlineMs = Date.now() + 48_000;

    const blueprintResponse = await generateJSON<BlueprintResponse>(fullPrompt, {
      systemInstruction,
      timeoutMs: 18_000,
      maxAttemptsPerModel: 1,
      deadlineMs,
    });

    // 3. If it's a clarification question, return it
    if (blueprintResponse?.kind === "clarification") {
      return NextResponse.json({
        kind: "clarification",
        question: blueprintResponse.question,
        options: blueprintResponse.options,
      });
    }

    if (
      blueprintResponse?.kind !== "blueprint" ||
      !blueprintResponse.blueprint ||
      !Array.isArray(blueprintResponse.blueprint.actions)
    ) {
      throw new Error("Gemini returned an unexpected blueprint format.");
    }

    // 4. Normalize mode ("task" vs "automation") and generate plain JS code
    const rawBlueprint = blueprintResponse.blueprint;
    const mode: ExecutionMode =
      validPreferredMode ?? inferExecutionMode(rawBlueprint);
    const blueprint = {
      ...rawBlueprint,
      mode,
    };

    const code = await generate(buildCodegenPrompt(blueprint), {
      systemInstruction: CODEGEN_SYSTEM_PROMPT,
      timeoutMs: 18_000,
      maxAttemptsPerModel: 1,
      deadlineMs,
    });

    // Clean up the code (remove markdown fences if the LLM added them)
    const cleanCode = code
      .trim()
      .replace(/^```(?:javascript|js|typescript|ts)?\s*\n?/i, "")
      .replace(/\n?```\s*$/i, "")
      .trim();

    if (!cleanCode) {
      throw new Error("Gemini returned empty workflow code.");
    }

    // 5. Always issue a signed token so execution works even without a DB
    const token = createAutomationToken(session.userId, cleanCode);

    // Compute cron schedule fields when creating a scheduled Automation
    const userPrefs = sanitizePreferences(preferences);
    const triggerCron =
      mode === "automation" &&
      blueprint.trigger?.type === "cron" &&
      typeof blueprint.trigger.schedule === "string" &&
      isValidCron(blueprint.trigger.schedule)
        ? blueprint.trigger.schedule.trim()
        : null;
    const scheduleLabel =
      triggerCron && blueprint.trigger.type === "cron"
        ? blueprint.trigger.humanReadable
        : null;
    const nextRunAt = triggerCron
      ? computeNextRunAt(triggerCron, new Date(), userPrefs.timezone)
      : null;

    // 6. Persist to database if available (Postgres on Vercel)
    let automationId: string | undefined;
    let persisted = false;

    if (process.env.DATABASE_URL) {
      try {
        // Ensure a User row exists because NextAuth uses JWT strategy without PrismaAdapter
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

        const automation = await prisma.automation.create({
          data: {
            userId: session.userId,
            input: effectiveInput,
            blueprint: JSON.stringify(blueprint, null, 2),
            code: cleanCode,
            status: "draft",
            schedule: triggerCron,
            scheduleLabel,
            nextRunAt,
          },
        });
        automationId = automation.id;
        persisted = true;
      } catch (dbError) {
        const dbMessage = dbError instanceof Error ? dbError.message : String(dbError);
        console.warn(
          "[automate] Database unavailable, continuing in stateless mode:",
          dbMessage
        );
      }
    }

    // 7. Return the result
    return NextResponse.json({
      kind: "blueprint",
      automation: {
        id: automationId ?? `temp-${Date.now()}`,
        token,
        persisted,
        mode,
        schedule: triggerCron,
        scheduleLabel,
        nextRunAt: nextRunAt?.toISOString() ?? null,
        title: blueprint.title,
        description: blueprint.description,
        blueprint,
        code: cleanCode,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Automate error:", error);
    return NextResponse.json(
      {
        error: "Something went wrong generating your automation.",
        details: message,
      },
      { status: 500 }
    );
  }
}
