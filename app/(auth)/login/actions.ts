"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { loginSchema } from "@/lib/validators";

export type LoginState =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function loginAction(
  _prev: LoginState | undefined,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString();
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Please fix the errors below", fieldErrors };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/inventory",
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) {
      // Cause messages from our authorize() throws.
      const cause = (err.cause as { err?: Error })?.err?.message;
      if (cause === "DISABLED") {
        return { ok: false, error: "Account disabled. Contact admin." };
      }
      return { ok: false, error: "Invalid email or password." };
    }
    // signIn throws a NEXT_REDIRECT on success — re-throw so Next handles it.
    throw err;
  }
}
