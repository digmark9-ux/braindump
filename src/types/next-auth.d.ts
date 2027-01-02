import "next-auth";

export type AuthProviderName = "google" | "microsoft";

declare module "next-auth" {
  interface Session {
    accessToken?: string;
    primaryProvider?: AuthProviderName;
    userId?: string;
    error?: string;
    user: {
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpires?: number;
    primaryProvider?: AuthProviderName;
    error?: string;
  }
}
