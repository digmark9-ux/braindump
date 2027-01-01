import { type NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { prisma } from "./db";
import { encryptSecret, refreshGoogleAccessToken } from "./crypto";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: [
            "openid",
            "email",
            "profile",
            "https://www.googleapis.com/auth/gmail.modify",
            "https://www.googleapis.com/auth/spreadsheets",
            "https://www.googleapis.com/auth/calendar",
          ].join(" "),
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],

  callbacks: {
    async session({ session, token }) {
      if (token?.accessToken) {
        session.accessToken = token.accessToken;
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
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.accessTokenExpires = account.expires_at
          ? account.expires_at * 1000
          : Date.now() + 3600 * 1000;
        delete token.error;

        // Save encrypted refresh token for background cron runs when Postgres is configured
        if (account.refresh_token && token.sub && process.env.DATABASE_URL) {
          try {
            const encryptedRefreshToken = encryptSecret(account.refresh_token);
            await prisma.user.upsert({
              where: { id: token.sub },
              update: {
                encryptedRefreshToken,
                email: user?.email ?? undefined,
                name: user?.name ?? undefined,
                image: user?.image ?? undefined,
              },
              create: {
                id: token.sub,
                email: user?.email ?? null,
                name: user?.name ?? null,
                image: user?.image ?? null,
                encryptedRefreshToken,
              },
            });
          } catch (dbErr) {
            console.warn("[auth] Could not persist encrypted refresh token:", dbErr);
          }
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

      try {
        const refreshed = await refreshGoogleAccessToken(token.refreshToken);
        return {
          ...token,
          accessToken: refreshed.accessToken,
          accessTokenExpires: Date.now() + refreshed.expiresIn * 1000,
          refreshToken: refreshed.refreshToken ?? token.refreshToken,
          error: undefined,
        };
      } catch (err) {
        console.error("[auth] Failed to refresh Google access token:", err);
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
