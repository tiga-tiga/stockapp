import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { authConfig } from "@/lib/auth.config";
import { loginSchema } from "@/lib/validators";
import { logAudit } from "@/lib/audit";

/**
 * Thrown so we can show a precise reason on the login page.
 * Auth.js catches these and returns `CredentialsSignin` to the client;
 * we attach a code via the error message that our login action parses.
 */
class AuthError extends Error {
  constructor(public code: "INVALID" | "DISABLED") {
    super(code);
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) throw new AuthError("INVALID");

        const { email, password } = parsed.data;
        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.email, email.toLowerCase()))
          .limit(1);

        if (!user) throw new AuthError("INVALID");
        if (!user.isActive) throw new AuthError("DISABLED");

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) throw new AuthError("INVALID");

        // Best-effort audit log; never block login on logging failure.
        try {
          await logAudit({
            userId: user.id,
            userEmailSnapshot: user.email,
            actionType: "LOGIN",
            entityType: "system",
          });
        } catch (err) {
          console.error("Audit log failed for LOGIN:", err);
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
});
