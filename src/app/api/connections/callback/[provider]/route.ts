/**
 * GET /api/connections/callback/[provider]
 * ────────────────────────────────────────
 * Completes the incremental OAuth linking flow for Google or Microsoft.
 * Stores the encrypted refresh token in Postgres (when configured) AND in
 * an HttpOnly AES-256-GCM encrypted cookie so linking works in zero-DB mode.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import type { AuthProviderName } from "@/types/next-auth";
import {
  GOOGLE_SCOPES,
  MICROSOFT_SCOPES,
  getMicrosoftTenantId,
} from "@/lib/crypto";
import {
  encodeConnectionCookie,
  getAppBaseUrl,
  getConnectionCallbackUrl,
  getConnectionCookieName,
  getCookieOptions,
  getStateCookieName,
  saveProviderAccount,
  verifyOAuthState,
} from "@/lib/connections";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: { provider: string } }
) {
  const baseUrl = getAppBaseUrl(req.nextUrl.origin);
  const rawProvider = context.params.provider;

  if (rawProvider !== "google" && rawProvider !== "microsoft") {
    return NextResponse.redirect(`${baseUrl}/?connect_error=invalid_provider`);
  }
  const provider: AuthProviderName = rawProvider;

  const clearState = (res: NextResponse) => {
    res.cookies.set(getStateCookieName(), "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  };

  const oauthError = req.nextUrl.searchParams.get("error");
  if (oauthError) {
    return clearState(
      NextResponse.redirect(
        `${baseUrl}/?connect_error=${encodeURIComponent(provider)}&reason=${encodeURIComponent(oauthError)}`
      )
    );
  }

  const session = await getServerSession(authOptions);
  if (!session?.userId) {
    return clearState(NextResponse.redirect(`${baseUrl}/?connect_error=auth_required`));
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const stateCookie = req.cookies.get(getStateCookieName())?.value;

  if (!code || !verifyOAuthState(state, stateCookie, session.userId, provider)) {
    return clearState(
      NextResponse.redirect(
        `${baseUrl}/?connect_error=${encodeURIComponent(provider)}&reason=invalid_state`
      )
    );
  }

  const redirectUri = getConnectionCallbackUrl(provider, req.nextUrl.origin);

  try {
    let tokenData: {
      access_token?: string;
      refresh_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (provider === "google") {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.GOOGLE_CLIENT_ID ?? "",
          client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
          code,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      tokenData = await tokenRes.json();
    } else {
      const tenantId = getMicrosoftTenantId();
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(
          tenantId
        )}/oauth2/v2.0/token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env.AZURE_AD_CLIENT_ID ?? "",
            client_secret: process.env.AZURE_AD_CLIENT_SECRET ?? "",
            code,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
            scope: MICROSOFT_SCOPES,
          }),
        }
      );
      tokenData = await tokenRes.json();
    }

    if (!tokenData.access_token) {
      throw new Error(
        tokenData.error_description || tokenData.error || "No access token returned."
      );
    }
    if (!tokenData.refresh_token) {
      throw new Error(
        "No refresh token returned. Please approve offline access and try again."
      );
    }

    // Fetch provider profile metadata (id, email, name)
    let providerAccountId = `${provider}-${session.userId}`;
    let email: string | undefined;
    let name: string | undefined;

    if (provider === "google") {
      const profileRes = await fetch(
        "https://www.googleapis.com/oauth2/v2/userinfo",
        {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        }
      );
      if (profileRes.ok) {
        const profile = await profileRes.json();
        if (profile.id) providerAccountId = String(profile.id);
        if (profile.email) email = String(profile.email);
        if (profile.name) name = String(profile.name);
      }
    } else {
      const profileRes = await fetch(
        "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
        {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        }
      );
      if (profileRes.ok) {
        const profile = await profileRes.json();
        if (profile.id) providerAccountId = String(profile.id);
        email =
          (typeof profile.mail === "string" && profile.mail) ||
          (typeof profile.userPrincipalName === "string" &&
            profile.userPrincipalName) ||
          undefined;
        if (profile.displayName) name = String(profile.displayName);
      }
    }

    await saveProviderAccount({
      userId: session.userId,
      provider,
      providerAccountId,
      refreshToken: tokenData.refresh_token,
      scope: tokenData.scope || (provider === "google" ? GOOGLE_SCOPES : MICROSOFT_SCOPES),
      email: email ?? null,
      name: name ?? null,
    });

    const res = clearState(
      NextResponse.redirect(`${baseUrl}/?connected=${encodeURIComponent(provider)}`)
    );

    // Also persist encrypted refresh token in an HttpOnly cookie so zero-DB mode works
    const encoded = encodeConnectionCookie({
      provider,
      ownerUserId: session.userId,
      refreshToken: tokenData.refresh_token,
      email,
      name,
      connectedAt: new Date().toISOString(),
    });
    if (encoded.length <= 3600) {
      res.cookies.set(getConnectionCookieName(provider), encoded, getCookieOptions());
    } else if (!process.env.DATABASE_URL) {
      console.warn(
        `[connections] ${provider} encrypted cookie exceeded safe size (${encoded.length} bytes) and DATABASE_URL is unset.`
      );
    }

    return res;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[connections] ${provider} callback failed:`, message);
    return clearState(
      NextResponse.redirect(
        `${baseUrl}/?connect_error=${encodeURIComponent(provider)}&reason=${encodeURIComponent(
          message.slice(0, 120)
        )}`
      )
    );
  }
}
