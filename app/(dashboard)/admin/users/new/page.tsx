import { NewUserForm } from "./new-user-form";

export default function NewUserPage() {
  return (
    <div className="container max-w-4xl py-10">
      <div className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Add user</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create a new account. The user can sign in immediately with the password
          you choose.
        </p>
      </div>
      <NewUserForm />
    </div>
  );
}
