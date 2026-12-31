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
import { generateJSON } from "@/lib/gemini";
import {
  BlueprintResponse,
  BLUEPRINT_SYSTEM_PROMPT,
  buildBlueprintPrompt,
} from "@/lib/prompts/blueprint";
import {
  CODEGEN_SYSTEM_PROMPT,
  buildCodegenPrompt,
} from "@/lib/prompts/codegen";
import { generate } from "@/lib/gemini";

export async function POST(req: NextRequest) {
  try {
    // 1. Auth check
    const session = await getServerSession(authOptions);
    if (!session?.userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { input, clarificationAnswer } = await req.json();
    if (!input?.trim()) {
      return NextResponse.json(
        { error: "Please describe what you want to automate." },
        { status: 400 }
      );
    }

    // 2. Generate blueprint (or clarification question)
    let fullPrompt = buildBlueprintPrompt(input);
    if (clarificationAnswer) {
      fullPrompt += `\n\nThe user answered your clarification: "${clarificationAnswer}"\nNow create the blueprint based on this clarification.`;
    }

    const blueprintResponse = await generateJSON<BlueprintResponse>(fullPrompt, {
      systemInstruction: BLUEPRINT_SYSTEM_PROMPT,
      temperature: 0.3,
    });

    // 3. If it's a clarification question, return it
    if (blueprintResponse.kind === "clarification") {
      return NextResponse.json({
        kind: "clarification",
        question: blueprintResponse.question,
        options: blueprintResponse.options,
      });
    }

    // 4. We have a blueprint — generate the code
    const { blueprint } = blueprintResponse;

    const code = await generate(buildCodegenPrompt(blueprint), {
      systemInstruction: CODEGEN_SYSTEM_PROMPT,
      temperature: 0.2,
    });

    // Clean up the code (remove markdown fences if the LLM added them)
    const cleanCode = code
      .replace(/^```(?:typescript|ts|javascript|js)?\n?/, "")
      .replace(/\n?```\s*$/, "")
      .trim();

    // 5. Save to database
    const automation = await prisma.automation.create({
      data: {
        userId: session.userId as string,
        input,
        blueprint: JSON.stringify(blueprint, null, 2),
        code: cleanCode,
        status: "draft",
      },
    });

    // 6. Return the result
    return NextResponse.json({
      kind: "blueprint",
      automation: {
        id: automation.id,
        title: blueprint.title,
        description: blueprint.description,
        blueprint,
        code: cleanCode,
      },
    });
  } catch (error: any) {
    console.error("Automate error:", error);
    return NextResponse.json(
      {
        error: "Something went wrong generating your automation.",
        details: error.message,
      },
      { status: 500 }
    );
  }
}
