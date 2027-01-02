import { type NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import AzureADProvider from "next-auth/providers/azure-ad";
import type { AuthProviderName } from "@/types/next-auth";
import {
  GOOGLE_SCOPES,
  MICROSOFT_SCOPES,
  getMicrosoftTenantId,
  isGoogleAuthConfigured,
  isMicrosoftAuthConfigured,
  refreshGoogleAccessToken,
  refreshMicrosoftAccessToken,
} from "./crypto";
import { normalizeProviderName, saveProviderAccount } from "./connections";

const providers: NextAuthOptions["providers"] = [];

if (isGoogleAuthConfigured()) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: GOOGLE_SCOPES,
          access_type: "offline",
          prompt: "consent",
        },
      },
    })
  );
}

if (isMicrosoftAuthConfigured()) {
  providers.push(
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: getMicrosoftTenantId(),
      authorization: {
        params: {
          scope: MICROSOFT_SCOPES,
          prompt: "select_account",
        },
      },
    })
  );
}

export const authOptions: NextAuthOptions = {
  providers,

  callbacks: {
    async session({ session, token }) {
      if (token?.accessToken) {
        session.accessToken = token.accessToken;
      }
      if (token?.primaryProvider) {
        session.primaryProvider = token.primaryProvider;
      }
      if (token?.sub) {
        session.userId = token.sub;
      }
      if (token?.error) {
        session.error = token.error;
      }
      return session;
    },
    async jwt({ token, account, user }) {
      if (account) {
        const provider: AuthProviderName = normalizeProviderName(account.provider);
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.primaryProvider = provider;
        token.accessTokenExpires = account.expires_at
          ? account.expires_at * 1000
          : Date.now() + 3600 * 1000;
        delete token.error;

        if (token.sub) {
          await saveProviderAccount({
            userId: token.sub,
            provider,
            providerAccountId: account.providerAccountId || token.sub,
            refreshToken: account.refresh_token,
            scope: account.scope,
            email: user?.email,
            name: user?.name,
            image: user?.image,
          });
        }
        return token;
      }

      if (
        token.accessTokenExpires &&
        Date.now() < token.accessTokenExpires - 60_000
      ) {
        return token;
      }

      if (!token.refreshToken) {
        return token;
      }

      const provider: AuthProviderName = normalizeProviderName(
        token.primaryProvider
      );

      try {
        const refreshed =
          provider === "microsoft"
            ? await refreshMicrosoftAccessToken(token.refreshToken)
            : await refreshGoogleAccessToken(token.refreshToken);

        return {
          ...token,
          accessToken: refreshed.accessToken,
          accessTokenExpires: Date.now() + refreshed.expiresIn * 1000,
          refreshToken: refreshed.refreshToken ?? token.refreshToken,
          error: undefined,
        };
      } catch (err) {
        console.error(`[auth] Failed to refresh ${provider} access token:`, err);
        return { ...token, error: "RefreshAccessTokenError" };
      }
    },
  },

  session: {
    strategy: "jwt",
  },

  pages: {
    signIn: "/",
  },
};
