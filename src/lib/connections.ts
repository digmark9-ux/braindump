/**
 * Multi-Provider Account Connections (Google + Microsoft, Teams-ready)
 * ─────────────────────────────────────────────────────────────────────
 * Lets a signed-in user connect Google, Microsoft, OR BOTH simultaneously:
 * - Primary provider token lives in the NextAuth JWT session.
 * - Secondary (linked) provider refresh token lives in:
 *   1) PostgreSQL `Account` table (encrypted with AES-256-GCM) when DATABASE_URL is set
 *   2) An HttpOnly AES-256-GCM encrypted cookie so linking works in zero-DB mode too
 *
 * Access tokens minted from refresh tokens are cached briefly in memory per
 * process to avoid unnecessary token-endpoint round-trips.
 */

import crypto from "crypto";
import { cookies } from "next/headers";
import type { Session } from "next-auth";
import type { AuthProviderName } from "@/types/next-auth";
import { prisma } from "./db";
import {
  decryptSecret,
  encryptSecret,
  isGoogleAuthConfigured,
  isMicrosoftAuthConfigured,
  refreshGoogleAccessToken,
  refreshMicrosoftAccessToken,
  signHmac,
  verifyHmac,
} from "./crypto";

export interface ProviderAuth {
  provider: AuthProviderName;
  accessToken: string;
  email?: string;
}

export interface ResolvedConnections {
  primaryProvider: AuthProviderName;
  google?: ProviderAuth;
  microsoft?: ProviderAuth;
}

export interface ConnectionStatus {
  google: {
    connected: boolean;
    available: boolean;
    email?: string;
    isPrimary: boolean;
    source?: "session" | "db" | "cookie";
    error?: string;
  };
  microsoft: {
    connected: boolean;
    available: boolean;
    email?: string;
    isPrimary: boolean;
    source?: "session" | "db" | "cookie";
    error?: string;
  };
  teams: {
    connected: false;
    available: false;
    comingSoon: true;
  };
}

interface CookiePayload {
  provider: AuthProviderName;
  ownerUserId: string;
  refreshToken: string;
  email?: string;
  name?: string;
  connectedAt: string;
}

const COOKIE_NAME: Record<AuthProviderName, string> = {
  google: "bd_conn_google",
  microsoft: "bd_conn_microsoft",
};

const STATE_COOKIE_NAME = "bd_conn_state";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 60; // 60 days

// Short-TTL in-memory cache of refreshed access tokens keyed by hash(refreshToken)
const accessTokenCache = new Map<
  string,
  { accessToken: string; expiresAt: number; rotatedRefreshToken?: string }
>();

function tokenCacheKey(provider: AuthProviderName, refreshToken: string): string {
  return `${provider}:${crypto.createHash("sha256").update(refreshToken).digest("hex").slice(0, 24)}`;
}

async function mintAccessToken(
  provider: AuthProviderName,
  refreshToken: string
): Promise<{ accessToken: string; rotatedRefreshToken?: string }> {
  const key = tokenCacheKey(provider, refreshToken);
  const cached = accessTokenCache.get(key);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return {
      accessToken: cached.accessToken,
      rotatedRefreshToken: cached.rotatedRefreshToken,
    };
  }

  const refreshed =
    provider === "google"
      ? await refreshGoogleAccessToken(refreshToken)
      : await refreshMicrosoftAccessToken(refreshToken);

  accessTokenCache.set(key, {
    accessToken: refreshed.accessToken,
    expiresAt: Date.now() + refreshed.expiresIn * 1000,
    rotatedRefreshToken: refreshed.refreshToken,
  });

  // Also cache under the rotated token if the provider issued a new one
  if (refreshed.refreshToken && refreshed.refreshToken !== refreshToken) {
    accessTokenCache.set(tokenCacheKey(provider, refreshed.refreshToken), {
      accessToken: refreshed.accessToken,
      expiresAt: Date.now() + refreshed.expiresIn * 1000,
      rotatedRefreshToken: refreshed.refreshToken,
    });
  }

  return {
    accessToken: refreshed.accessToken,
    rotatedRefreshToken: refreshed.refreshToken,
  };
}

export function normalizeProviderName(raw?: string | null): AuthProviderName {
  if (raw === "microsoft" || raw === "azure-ad") return "microsoft";
  return "google";
}

export function getAppBaseUrl(reqOrigin?: string): string {
  if (process.env.NEXTAUTH_URL?.trim()) {
    return process.env.NEXTAUTH_URL.trim().replace(/\/+$/, "");
  }
  if (reqOrigin) {
    return reqOrigin.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export function getConnectionCallbackUrl(
  provider: AuthProviderName,
  reqOrigin?: string
): string {
  return `${getAppBaseUrl(reqOrigin)}/api/connections/callback/${provider}`;
}

export function createOAuthState(
  userId: string,
  provider: AuthProviderName
): string {
  const payload = Buffer.from(
    JSON.stringify({
      u: userId,
      p: provider,
      n: crypto.randomBytes(12).toString("base64url"),
      t: Date.now(),
    }),
    "utf8"
  ).toString("base64url");
  const sig = signHmac(payload);
  return `${payload}.${sig}`;
}

export function verifyOAuthState(
  state: string | null,
  expectedCookie: string | undefined,
  expectedUserId: string,
  expectedProvider: AuthProviderName
): boolean {
  if (!state || !expectedCookie || state !== expectedCookie) return false;
  const dot = state.indexOf(".");
  if (dot <= 0) return false;
  const payloadB64 = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  if (!verifyHmac(payloadB64, sig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    const ageMs = Date.now() - Number(parsed.t);
    return (
      parsed.u === expectedUserId &&
      parsed.p === expectedProvider &&
      ageMs >= 0 &&
      ageMs < 15 * 60 * 1000
    );
  } catch {
    return false;
  }
}

export function getStateCookieName(): string {
  return STATE_COOKIE_NAME;
}

export function getConnectionCookieName(provider: AuthProviderName): string {
  return COOKIE_NAME[provider];
}

export function encodeConnectionCookie(payload: CookiePayload): string {
  return encryptSecret(JSON.stringify(payload));
}

export function readConnectionCookie(
  provider: AuthProviderName,
  expectedUserId: string
): CookiePayload | null {
  try {
    const raw = cookies().get(COOKIE_NAME[provider])?.value;
    if (!raw) return null;
    const parsed = JSON.parse(decryptSecret(raw)) as CookiePayload;
    if (
      parsed.provider !== provider ||
      parsed.ownerUserId !== expectedUserId ||
      !parsed.refreshToken
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persist an encrypted refresh token for a user+provider in Postgres when DATABASE_URL is configured.
 * Also mirrors Google refresh tokens to `User.encryptedRefreshToken` for backwards compatibility.
 */
export async function saveProviderAccount(params: {
  userId: string;
  provider: AuthProviderName;
  providerAccountId: string;
  refreshToken?: string | null;
  scope?: string | null;
  email?: string | null;
  name?: string | null;
  image?: string | null;
}): Promise<void> {
  if (!process.env.DATABASE_URL) return;

  const {
    userId,
    provider,
    providerAccountId,
    refreshToken,
    scope,
    email,
    name,
    image,
  } = params;

  const encryptedRefresh = refreshToken ? encryptSecret(refreshToken) : undefined;

  try {
    await prisma.user.upsert({
      where: { id: userId },
      update: {
        email: email ?? undefined,
        name: name ?? undefined,
        image: image ?? undefined,
        ...(provider === "google" && encryptedRefresh
          ? { encryptedRefreshToken: encryptedRefresh }
          : {}),
      },
      create: {
        id: userId,
        email: email ?? null,
        name: name ?? null,
        image: image ?? null,
        ...(provider === "google" && encryptedRefresh
          ? { encryptedRefreshToken: encryptedRefresh }
          : {}),
      },
    });

    if (encryptedRefresh) {
      // Remove any previous linked account for this user+provider if providerAccountId changed
      await prisma.account.deleteMany({
        where: {
          userId,
          provider,
          NOT: { providerAccountId },
        },
      });

      await prisma.account.upsert({
        where: {
          provider_providerAccountId: {
            provider,
            providerAccountId,
          },
        },
        update: {
          userId,
          refresh_token: encryptedRefresh,
          scope: scope ?? undefined,
          token_type: email ?? undefined, // Store linked display email cleanly without schema change
        },
        create: {
          userId,
          type: "oauth",
          provider,
          providerAccountId,
          refresh_token: encryptedRefresh,
          scope: scope ?? null,
          token_type: email ?? null,
        },
      });
    }
  } catch (err) {
    console.warn(`[connections] Could not persist ${provider} account:`, err);
  }
}

export async function removeProviderAccount(
  userId: string,
  provider: AuthProviderName
): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  try {
    await prisma.account.deleteMany({ where: { userId, provider } });
    if (provider === "google") {
      await prisma.user.update({
        where: { id: userId },
        data: { encryptedRefreshToken: null },
      });
    }
  } catch (err) {
    console.warn(`[connections] Could not remove ${provider} account:`, err);
  }
}

export function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  };
}

/**
 * Resolve live access tokens for Google and/or Microsoft for the signed-in user.
 */
export async function resolveConnections(
  session: Session
): Promise<ResolvedConnections> {
  const primaryProvider: AuthProviderName = normalizeProviderName(
    session.primaryProvider
  );
  const resolved: ResolvedConnections = { primaryProvider };

  if (session.userId && session.accessToken) {
    resolved[primaryProvider] = {
      provider: primaryProvider,
      accessToken: session.accessToken,
      email: session.user?.email ?? undefined,
    };
  }

  const userId = session.userId;
  if (!userId) return resolved;

  const otherProviders: AuthProviderName[] = (["google", "microsoft"] as const).filter(
    (p) => !resolved[p]
  );

  for (const provider of otherProviders) {
    // 1. Check PostgreSQL Account table first when configured
    if (process.env.DATABASE_URL) {
      try {
        const acct = await prisma.account.findFirst({
          where: { userId, provider },
          select: { id: true, refresh_token: true, token_type: true },
        });
        if (acct?.refresh_token) {
          const rawRefresh = decryptSecret(acct.refresh_token);
          const minted = await mintAccessToken(provider, rawRefresh);
          if (minted.rotatedRefreshToken && minted.rotatedRefreshToken !== rawRefresh) {
            await prisma.account
              .update({
                where: { id: acct.id },
                data: { refresh_token: encryptSecret(minted.rotatedRefreshToken) },
              })
              .catch(() => {});
          }
          resolved[provider] = {
            provider,
            accessToken: minted.accessToken,
            email: acct.token_type || undefined,
          };
          continue;
        }
      } catch (err) {
        console.warn(`[connections] DB ${provider} refresh failed:`, err);
      }
    }

    // 2. Fallback to encrypted HttpOnly linking cookie (zero-DB mode)
    const cookieData = readConnectionCookie(provider, userId);
    if (cookieData) {
      try {
        const minted = await mintAccessToken(provider, cookieData.refreshToken);
        resolved[provider] = {
          provider,
          accessToken: minted.accessToken,
          email: cookieData.email,
        };
      } catch (err) {
        console.warn(`[connections] Cookie ${provider} refresh failed:`, err);
      }
    }
  }

  return resolved;
}

/**
 * Resolve safe, non-secret connection status for UI display.
 */
export async function getConnectionStatus(
  session: Session
): Promise<ConnectionStatus> {
  const primaryProvider = normalizeProviderName(session.primaryProvider);
  const status: ConnectionStatus = {
    google: {
      connected: false,
      available: isGoogleAuthConfigured(),
      isPrimary: primaryProvider === "google",
    },
    microsoft: {
      connected: false,
      available: isMicrosoftAuthConfigured(),
      isPrimary: primaryProvider === "microsoft",
    },
    teams: {
      connected: false,
      available: false,
      comingSoon: true,
    },
  };

  if (session.accessToken) {
    status[primaryProvider] = {
      ...status[primaryProvider],
      connected: true,
      email: session.user?.email ?? undefined,
      source: "session",
      error: session.error,
    };
  }

  if (!session.userId) return status;

  for (const provider of ["google", "microsoft"] as const) {
    if (status[provider].connected) continue;

    if (process.env.DATABASE_URL) {
      try {
        const acct = await prisma.account.findFirst({
          where: { userId: session.userId, provider },
          select: { refresh_token: true, token_type: true, providerAccountId: true },
        });
        if (acct?.refresh_token) {
          status[provider] = {
            ...status[provider],
            connected: true,
            email: acct.token_type || undefined,
            source: "db",
          };
          continue;
        }
      } catch {
        // Ignore and check cookie fallback
      }
    }

    const cookieData = readConnectionCookie(provider, session.userId);
    if (cookieData) {
      status[provider] = {
        ...status[provider],
        connected: true,
        email: cookieData.email,
        source: "cookie",
      };
    }
  }

  return status;
}

/**
 * Resolve stored tokens for background cron executions (supports Google, Microsoft, or both).
 */
export async function resolveCronConnections(user: {
  id: string;
  email: string | null;
  encryptedRefreshToken: string | null;
  accounts: Array<{
    id: string;
    provider: string;
    refresh_token: string | null;
    token_type: string | null;
  }>;
}): Promise<ResolvedConnections> {
  const result: ResolvedConnections = { primaryProvider: "google" };

  for (const acct of user.accounts) {
    if (!acct.refresh_token) continue;
    const provider = normalizeProviderName(acct.provider);
    if (result[provider]) continue;
    try {
      const rawRefresh = decryptSecret(acct.refresh_token);
      const minted = await mintAccessToken(provider, rawRefresh);
      if (minted.rotatedRefreshToken && minted.rotatedRefreshToken !== rawRefresh) {
        await prisma.account
          .update({
            where: { id: acct.id },
            data: { refresh_token: encryptSecret(minted.rotatedRefreshToken) },
          })
          .catch(() => {});
      }
      result[provider] = {
        provider,
        accessToken: minted.accessToken,
        email: acct.token_type || user.email || undefined,
      };
    } catch (err) {
      console.warn(`[cron] Failed to refresh ${provider} token for ${user.id}:`, err);
    }
  }

  // Legacy Google fallback stored on User.encryptedRefreshToken
  if (!result.google && user.encryptedRefreshToken) {
    try {
      const rawRefresh = decryptSecret(user.encryptedRefreshToken);
      const minted = await mintAccessToken("google", rawRefresh);
      result.google = {
        provider: "google",
        accessToken: minted.accessToken,
        email: user.email || undefined,
      };
    } catch (err) {
      console.warn(`[cron] Legacy Google refresh failed for ${user.id}:`, err);
    }
  }

  result.primaryProvider = result.google ? "google" : "microsoft";
  return result;
}
