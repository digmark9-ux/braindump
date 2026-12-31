/**
 * Prompt Test Harness
 * ────────────────────
 * Iterate on your LLM prompts WITHOUT running the web app.
 *
 * Usage:
 *   npm run test:prompts
 *
 * This runs your blueprint + codegen prompts against sample inputs
 * so you can see exactly what Gemini produces and iterate on quality.
 *
 * Add your own test cases below. The more diverse, the better.
 */

import { generateJSON, generate } from "../src/lib/gemini";
import {
  BlueprintResponse,
  BLUEPRINT_SYSTEM_PROMPT,
  buildBlueprintPrompt,
} from "../src/lib/prompts/blueprint";
import {
  CODEGEN_SYSTEM_PROMPT,
  buildCodegenPrompt,
} from "../src/lib/prompts/codegen";

// ─── Test Cases ──────────────────────────────────────────────
// Add more! The weirder/more vague, the better for testing.

const TEST_CASES = [
  // Clear requests
  "Every morning at 9am, email me a list of my unread emails",
  "Save all emails from my boss to a Google Sheet",
  "Create a calendar event when I get an email with the word 'meeting' in the subject",

  // Vague requests (should trigger clarification)
  "keep my inbox clean",
  "organize my stuff",
  "do the Monday thing",
  "remind me about things",

  // Multi-step requests
  "Check my calendar for today's meetings and email me a summary of each one",
  "Read the first row of my tasks spreadsheet and create calendar events for any items due this week",

  // Edge cases
  "When I get an email from noreply@github.com, save the subject line to a sheet",
  "Email my wife a list of my meetings tomorrow",
];

// ─── Runner ──────────────────────────────────────────────────

async function runTestCases() {
  console.log("═══════════════════════════════════════════════");
  console.log("  🧠 BrainDump — Prompt Test Harness");
  console.log("═══════════════════════════════════════════════\n");

  let passed = 0;
  let needsClarification = 0;
  let errors = 0;

  for (let i = 0; i < TEST_CASES.length; i++) {
    const input = TEST_CASES[i];
    console.log(`\n─── Test ${i + 1}/${TEST_CASES.length} ───`);
    console.log(`Input: "${input}"\n`);

    try {
      // Step 1: Generate blueprint
      const prompt = buildBlueprintPrompt(input);
      const response = await generateJSON<BlueprintResponse>(prompt, {
        systemInstruction: BLUEPRINT_SYSTEM_PROMPT,
        temperature: 0.3,
      });

      if (response.kind === "clarification") {
        console.log(`🤔 CLARIFICATION: ${response.question}`);
        if (response.options) {
          console.log(`   Options: ${response.options.join(", ")}`);
        }
        needsClarification++;
      } else {
        console.log(`✅ BLUEPRINT:`);
        console.log(`   Title: ${response.blueprint.title}`);
        console.log(`   Trigger: ${response.blueprint.trigger.type}`);
        console.log(`   Actions: ${response.blueprint.actions.length}`);
        response.blueprint.actions.forEach((action, j) => {
          console.log(`     ${j + 1}. ${action.connector}.${action.operation}`);
        });
        passed++;

        // Step 2: Generate code
        console.log(`\n📝 GENERATED CODE:`);
        const code = await generate(buildCodegenPrompt(response.blueprint), {
          systemInstruction: CODEGEN_SYSTEM_PROMPT,
          temperature: 0.2,
        });
        // Show first 10 lines of generated code
        const lines = code.split("\n").slice(0, 10);
        lines.forEach((line) => console.log(`   ${line}`));
        if (code.split("\n").length > 10) {
          console.log(`   ... (${code.split("\n").length - 10} more lines)`);
        }
      }
    } catch (error: any) {
      console.log(`❌ ERROR: ${error.message}`);
      errors++;
    }
  }

  // ─── Summary ───────────────────────────────────────────────
  console.log("\n═══════════════════════════════════════════════");
  console.log("  📊 Results");
  console.log("═══════════════════════════════════════════════");
  console.log(`  Total:              ${TEST_CASES.length}`);
  console.log(`  ✅ Blueprints:      ${passed}`);
  console.log(`  🤔 Clarifications:  ${needsClarification}`);
  console.log(`  ❌ Errors:          ${errors}`);
  console.log(`  Blueprint rate:     ${((passed / TEST_CASES.length) * 100).toFixed(0)}%`);
  console.log("═══════════════════════════════════════════════\n");

  console.log("💡 Tips for improving:");
  console.log("   - If too many vague inputs get blueprints, tighten the prompt rules");
  console.log("   - If clear inputs get clarifications, loosen the threshold");
  console.log("   - If code has errors, add more examples to CODEGEN_SYSTEM_PROMPT");
  console.log("   - Try different temperatures (lower = more consistent)");
}

runTestCases().catch(console.error);
