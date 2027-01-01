/**
 * Admin Access Helper
 * ───────────────────
 * If ADMIN_EMAILS is configured (comma-separated), only those emails have
 * global access to all testers' sanitized feedback and shared PromptExamples.
 * If unset, signed-in users are safely scoped to their own rows only.
 */

export function isGlobalAdmin(email?: string | null): boolean {
  const configured = process.env.ADMIN_EMAILS?.trim();
  if (!configured || !email) return false;
  const allowlist = configured
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.trim().toLowerCase());
}
