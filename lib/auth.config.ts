import type { NextAuthConfig } from "next-auth";
import type { UserRole } from "@/lib/db/schema";

/**
 * Edge-safe Auth.js config. No DB/bcrypt imports here — those go in lib/auth.ts.
 * This file is imported by middleware.ts.
 */
export const authConfig = {
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const path = nextUrl.pathname;

      const isLoginPage = path.startsWith("/login");
      const isApiAuth = path.startsWith("/api/auth");
      const isHealthCheck = path === "/api/health";
      const isPublic = isLoginPage || isApiAuth || isHealthCheck;

      if (isPublic) {
        // If already logged in and visiting /login, bounce to dashboard.
        if (isLoggedIn && isLoginPage) {
          return Response.redirect(new URL("/inventory", nextUrl));
        }
        return true;
      }

      if (!isLoggedIn) return false; // triggers redirect to signIn page

      // Admin-only gate.
      if (path.startsWith("/admin")) {
        const role = (auth?.user as { role?: UserRole } | undefined)?.role;
        if (role !== "ADMIN") {
          return Response.redirect(new URL("/forbidden", nextUrl));
        }
      }

      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = (user as { id: string }).id;
        token.role = (user as { role: UserRole }).role;
        token.name = user.name;
        token.email = user.email;
      }
      return token;
    },
    session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as UserRole;
        session.user.name = token.name as string;
        session.user.email = token.email as string;
      }
      return session;
    },
  },
  providers: [], // populated in lib/auth.ts (Credentials needs bcrypt — Node only)
} satisfies NextAuthConfig;
