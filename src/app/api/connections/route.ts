/**
 * GET /api/connections
 * ────────────────────
 * Returns safe, non-secret connection status for Google, Microsoft, and Teams.
 * Never exposes access tokens or refresh tokens.
 */

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getConnectionStatus } from "@/lib/connections";
import {
  isGoogleAuthConfigured,
  isMicrosoftAuthConfigured,
} from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.json({
      google: {
        connected: false,
        available: isGoogleAuthConfigured(),
        isPrimary: false,
      },
      microsoft: {
        connected: false,
        available: isMicrosoftAuthConfigured(),
        isPrimary: false,
      },
      teams: {
        connected: false,
        available: false,
        comingSoon: true,
      },
    });
  }

  const status = await getConnectionStatus(session);
  return NextResponse.json(status);
}
