/**
 * Script Executor (V0 — no container sandbox yet)
 * ─────────────────────────────────────────────────
 * In V0, we execute generated scripts directly in the Node process
 * with a scoped context. This is safe ENOUGH for a dev prototype
 * because:
 *   1. The context only exposes the specific connector helpers
 *   2. The script can't access the filesystem or network directly
 *   3. We enforce a timeout
 *
 * In V1, replace this with Docker/gVisor isolation.
 */

import { AutomationContext, AutomationResult } from "../connectors";

export interface ExecutionOptions {
  /** Timeout in milliseconds. Default: 52s (inside Vercel maxDuration=60) */
  timeoutMs?: number;
}

/**
 * Execute a generated automation script.
 *
 * The script should define `async function runAutomation(context)`.
 * We wrap it and call it with the provided context.
 */
export async function executeScript(
  code: string,
  context: AutomationContext,
  options: ExecutionOptions = {}
): Promise<AutomationResult> {
  const timeoutMs = options.timeoutMs ?? 52_000;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    // Clean up markdown fences or accidental export keywords from LLM output
    const sanitizedCode = code
      .trim()
      .replace(/^```(?:javascript|js|typescript|ts)?\s*\n?/i, "")
      .replace(/\n?```\s*$/i, "")
      .replace(/^\s*export\s+(?:default\s+)?(?=async\s+function\s+runAutomation|function\s+runAutomation)/gm, "")
      .trim();

    // Wrap the generated code in a module that exports runAutomation
    const wrappedCode = `
      ${sanitizedCode}

      // Export the function if it exists
      if (typeof runAutomation === 'function') {
        module.exports = { runAutomation };
      } else {
        throw new Error('Generated script does not define runAutomation()');
      }
    `;

    // Create a sandboxed module using Node's VM
    const vm = await import("vm");
    const sandbox = {
      module: { exports: {} as { runAutomation?: (ctx: AutomationContext) => Promise<AutomationResult> } },
      console: {
        log: (...args: unknown[]) => console.log("[script]", ...args),
        error: (...args: unknown[]) => console.error("[script]", ...args),
        warn: (...args: unknown[]) => console.warn("[script]", ...args),
      },
      // Safe standard built-ins (no require, process, fs, net, child_process)
      Promise,
      Date,
      Math,
      JSON,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      Error,
      Map,
      Set,
      URL,
      URLSearchParams,
      Intl,
    };

    const script = new vm.Script(wrappedCode);
    const vmContext = vm.createContext(sandbox);
    script.runInContext(vmContext, { timeout: 5_000 });

    const { runAutomation } = sandbox.module.exports;

    if (typeof runAutomation !== "function") {
      throw new Error("Script did not export runAutomation function");
    }

    // Run with timeout and clean up the timer afterward
    const result = await Promise.race([
      runAutomation(context),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error(`Script timed out after ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ]);

    if (!result || typeof result !== "object" || typeof result.success !== "boolean") {
      return {
        success: true,
        message: "Automation completed.",
        data: result,
      };
    }

    return result as AutomationResult;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `Execution error: ${message}`,
    };
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}
