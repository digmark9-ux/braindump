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
  /** Timeout in milliseconds. Default: 30s */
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
  const timeoutMs = options.timeoutMs ?? 30_000;

  try {
    // Wrap the generated code in a module that exports runAutomation
    const wrappedCode = `
      ${code}
      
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
      module: { exports: {} as any },
      console: {
        log: (...args: any[]) => console.log("[script]", ...args),
        error: (...args: any[]) => console.error("[script]", ...args),
      },
      // Deliberately NO access to: require, process, fs, net, child_process
    };

    const script = new vm.Script(wrappedCode);
    const vmContext = vm.createContext(sandbox);
    script.runInContext(vmContext);

    const { runAutomation } = sandbox.module.exports;

    if (typeof runAutomation !== "function") {
      throw new Error("Script did not export runAutomation function");
    }

    // Run with timeout
    const result = await Promise.race([
      runAutomation(context),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Script timed out after ${timeoutMs}ms`)),
          timeoutMs
        )
      ),
    ]);

    return result as AutomationResult;
  } catch (error: any) {
    return {
      success: false,
      message: `Execution error: ${error.message}`,
    };
  }
}
