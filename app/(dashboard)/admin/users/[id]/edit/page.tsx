import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { EditUserForm } from "./edit-user-form";

export const dynamic = "force-dynamic";

export default async function EditUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  const currentUserId = session!.user.id;

  const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!target) notFound();

  return (
    <div className="container max-w-4xl py-10">
      <div className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Edit user</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Update name, role, status, or reset the password.
        </p>
      </div>
      <EditUserForm
        userId={target.id}
        initial={{
          name: target.name,
          email: target.email,
          role: target.role,
          isActive: target.isActive,
        }}
        isSelf={target.id === currentUserId}
      />
    </div>
  );
}
