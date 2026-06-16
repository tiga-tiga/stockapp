import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Sidebar, MobileHeader } from "./sidebar";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const sidebarProps = {
    userName: session.user.name ?? "User",
    userEmail: session.user.email ?? "",
    userRole: session.user.role,
  };

  return (
    <div className="flex min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to main content
      </a>
      <Sidebar {...sidebarProps} />
      <div className="flex flex-1 flex-col overflow-x-hidden bg-background">
        <MobileHeader {...sidebarProps} />
        <main id="main-content" className="flex-1 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
