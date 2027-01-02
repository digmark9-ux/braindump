/**
 * GET /api/connections/connect?provider=google|microsoft
 * ──────────────────────────────────────────────────────
 * Starts an incremental OAuth flow to LINK a second workspace account
 * (Google or Microsoft) to the currently signed-in BrainDump user.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import type { AuthProviderName } from "@/types/next-auth";
import {
  GOOGLE_SCOPES,
  MICROSOFT_SCOPES,
  getMicrosoftTenantId,
  isGoogleAuthConfigured,
  isMicrosoftAuthConfigured,
} from "@/lib/crypto";
import {
  createOAuthState,
  getAppBaseUrl,
  getConnectionCallbackUrl,
  getStateCookieName,
} from "@/lib/connections";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const baseUrl = getAppBaseUrl(req.nextUrl.origin);
  const rawProvider = req.nextUrl.searchParams.get("provider");

  if (rawProvider !== "google" && rawProvider !== "microsoft") {
    return NextResponse.redirect(`${baseUrl}/?connect_error=invalid_provider`);
  }

  const provider: AuthProviderName = rawProvider;
  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return NextResponse.redirect(`${baseUrl}/?connect_error=auth_required`);
  }

  if (provider === "google" && !isGoogleAuthConfigured()) {
    return NextResponse.redirect(`${baseUrl}/?connect_error=google_not_configured`);
  }
  if (provider === "microsoft" && !isMicrosoftAuthConfigured()) {
    return NextResponse.redirect(`${baseUrl}/?connect_error=microsoft_not_configured`);
  }

  const state = createOAuthState(session.userId, provider);
  const redirectUri = getConnectionCallbackUrl(provider, req.nextUrl.origin);

  let authorizeUrl: string;
  if (provider === "google") {
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });
    authorizeUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  } else {
    const tenantId = getMicrosoftTenantId();
    const params = new URLSearchParams({
      client_id: process.env.AZURE_AD_CLIENT_ID ?? "",
      redirect_uri: redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: MICROSOFT_SCOPES,
      prompt: "select_account",
      state,
    });
    authorizeUrl = `https://login.microsoftonline.com/${encodeURIComponent(
      tenantId
    )}/oauth2/v2.0/authorize?${params.toString()}`;
  }

  const res = NextResponse.redirect(authorizeUrl);
  res.cookies.set(getStateCookieName(), state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 15 * 60,
  });
  return res;
}
