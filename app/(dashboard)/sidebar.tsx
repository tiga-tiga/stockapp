"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Receipt,
  History,
  Users,
  LogOut,
  Menu,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/lib/db/schema";
import { can, type Permission } from "@/lib/auth/permissions";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { logoutAction } from "./logout-action";

interface SidebarProps {
  userName: string;
  userEmail: string;
  userRole: UserRole;
}

interface NavLink {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  disabled?: boolean;
  /** When set, the link only renders for roles that have this permission. */
  requires?: Permission;
}

const baseLinks: NavLink[] = [
  { href: "/inventory", label: "Inventory", icon: Package },
  { href: "/sales", label: "Sales", icon: Receipt, requires: "sale:read" },
  { href: "/timeline", label: "Timeline", icon: History, requires: "audit:read_own" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
];

function SidebarNav({
  userName,
  userEmail,
  userRole,
  onNavigate,
}: SidebarProps & { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <>
      <div className="px-6 py-5 border-b">
        <div className="text-lg font-semibold tracking-tight">SAVANNA</div>
        <div className="text-xs text-muted-foreground">Inventory</div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4">
        {baseLinks
          .filter((l) => !l.requires || can(userRole, l.requires))
          .map(({ href, label, icon: Icon, disabled }) => {
          const active = !disabled && pathname.startsWith(href);
          if (disabled) {
            return (
              <div
                key={href}
                className="flex cursor-not-allowed items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground/60"
                title="Coming in a future phase"
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                <span className="ml-auto text-[10px] uppercase tracking-wide">soon</span>
              </div>
            );
          }
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-accent text-accent-foreground font-medium"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </Link>
          );
        })}

        {userRole === "ADMIN" && (
          <>
            <div className="pt-4 pb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Admin
            </div>
            <Link
              href="/admin/users"
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                pathname.startsWith("/admin/users")
                  ? "bg-accent text-accent-foreground font-medium"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              <Users className="h-4 w-4" />
              <span>Users</span>
            </Link>
          </>
        )}
      </nav>

      <div className="border-t p-3">
        <div className="mb-2 px-2">
          <div className="text-sm font-medium truncate">{userName}</div>
          <div className="text-xs text-muted-foreground truncate">{userEmail}</div>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </form>
      </div>
    </>
  );
}

export function Sidebar(props: SidebarProps) {
  return (
    <aside className="hidden md:flex h-screen w-64 flex-col border-r bg-card">
      <SidebarNav {...props} />
    </aside>
  );
}

export function MobileHeader(props: SidebarProps) {
  const [open, setOpen] = useState(false);

  return (
    <header className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 border-b bg-background px-3 py-2">
      <Sheet open={open} onOpenChange={setOpen}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Site navigation</SheetDescription>
          </SheetHeader>
          <div className="flex h-full flex-col">
            <SidebarNav {...props} onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
      <div className="text-sm font-semibold tracking-tight">SAVANNA</div>
      <div className="w-9" aria-hidden />
    </header>
  );
}
