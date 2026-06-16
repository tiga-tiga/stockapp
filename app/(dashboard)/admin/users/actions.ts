"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { logAudit, logFieldChanges } from "@/lib/audit";
import {
  createUserSchema,
  updateUserSchema,
  type CreateUserInput,
} from "@/lib/validators";

const BCRYPT_ROUNDS = 10;

export type ActionState =
  | { ok: true; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

async function requireAdmin() {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    throw new Error("Forbidden");
  }
  return session.user;
}

function zodToFieldErrors(issues: { path: (string | number)[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path[0]?.toString();
    if (key && !out[key]) out[key] = i.message;
  }
  return out;
}

export async function createUserAction(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin();

  const raw: Partial<CreateUserInput> = {
    name: formData.get("name")?.toString() ?? "",
    email: formData.get("email")?.toString() ?? "",
    password: formData.get("password")?.toString() ?? "",
    role: formData.get("role")?.toString() as CreateUserInput["role"],
  };

  const parsed = createUserSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the errors below",
      fieldErrors: zodToFieldErrors(parsed.error.issues),
    };
  }

  const { name, email, password, role } = parsed.data;

  // Uniqueness check before opening the transaction (cheaper failure path).
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    return {
      ok: false,
      error: "An account with this email already exists.",
      fieldErrors: { email: "Email already in use" },
    };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  let newUserId: string;
  try {
    newUserId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ name, email, passwordHash, role })
        .returning({ id: users.id });

      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "USER_CREATED",
          entityType: "user",
          entityId: created.id,
          metadata: { name, email, role },
        },
        tx,
      );

      return created.id;
    });
  } catch (err) {
    console.error("createUserAction:", err);
    return { ok: false, error: "Failed to create user. Please try again." };
  }

  revalidatePath("/admin/users");
  redirect(`/admin/users?created=${newUserId}`);
}

export async function updateUserAction(
  userId: string,
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin();

  const raw = {
    name: formData.get("name")?.toString() ?? "",
    role: formData.get("role")?.toString(),
    isActive: formData.get("isActive") === "true",
    password: formData.get("password")?.toString() ?? "",
  };

  const parsed = updateUserSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the errors below",
      fieldErrors: zodToFieldErrors(parsed.error.issues),
    };
  }

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return { ok: false, error: "User not found." };

  const isSelf = actor.id === userId;
  const { name, role, isActive, password } = parsed.data;

  // Self-protection: an admin cannot demote or disable themselves.
  if (isSelf) {
    if (role !== "ADMIN") {
      return { ok: false, error: "You cannot change your own admin role." };
    }
    if (!isActive) {
      return { ok: false, error: "You cannot disable your own account." };
    }
  }

  const changes: Array<{ field: string; oldValue: unknown; newValue: unknown }> = [];
  if (target.name !== name) changes.push({ field: "name", oldValue: target.name, newValue: name });
  if (target.role !== role) changes.push({ field: "role", oldValue: target.role, newValue: role });
  if (target.isActive !== isActive)
    changes.push({ field: "is_active", oldValue: target.isActive, newValue: isActive });
  if (password) changes.push({ field: "password", oldValue: "***", newValue: "***" });

  if (changes.length === 0) {
    return { ok: true, message: "No changes." };
  }

  const updatePatch: Partial<typeof users.$inferInsert> = {
    name,
    role,
    isActive,
    updatedAt: new Date(),
  };
  if (password) updatePatch.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set(updatePatch).where(eq(users.id, userId));

      await logFieldChanges(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "USER_UPDATED",
          entityType: "user",
          entityId: userId,
          metadata: { targetEmail: target.email },
        },
        changes,
        tx,
      );
    });
  } catch (err) {
    console.error("updateUserAction:", err);
    return { ok: false, error: "Failed to update user." };
  }

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}/edit`);
  return { ok: true, message: "User updated." };
}

export async function deleteUserAction(userId: string): Promise<ActionState> {
  const actor = await requireAdmin();

  if (actor.id === userId) {
    return { ok: false, error: "You cannot disable your own account." };
  }

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return { ok: false, error: "User not found." };

  if (!target.isActive) {
    return { ok: true, message: "User was already disabled." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(users.id, userId));

      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "USER_DELETED",
          entityType: "user",
          entityId: userId,
          fieldChanged: "is_active",
          oldValue: "true",
          newValue: "false",
          metadata: { targetEmail: target.email, softDelete: true },
        },
        tx,
      );
    });
  } catch (err) {
    console.error("deleteUserAction:", err);
    return { ok: false, error: "Failed to disable user." };
  }

  revalidatePath("/admin/users");
  return { ok: true, message: "User disabled." };
}
