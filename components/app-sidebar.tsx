"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  Crosshair,
  LayoutDashboard,
  Megaphone,
  Search,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LogoutButton } from "@/components/logout-button";

const nav = [
  { href: "/today", label: "Today", icon: LayoutDashboard },
  { href: "/discover", label: "Discover", icon: Search },
  { href: "/accounts", label: "Accounts", icon: Building2 },
  { href: "/people", label: "People", icon: Users },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/insights", label: "Insights", icon: BarChart3 },
];

export function AppSidebar({
  workspaceName,
  email,
}: {
  workspaceName: string;
  email?: string;
}) {
  const pathname = usePathname();

  return (
    <aside className="hidden min-h-screen w-64 shrink-0 border-r bg-muted/20 lg:flex lg:flex-col">
      <div className="border-b px-5 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <div className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
            <Crosshair className="size-4" />
          </div>
          <div>
            <div className="text-sm leading-none">GTM Outbound OS</div>
            <div className="mt-1 max-w-[165px] truncate text-xs font-normal text-muted-foreground">
              {workspaceName}
            </div>
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {nav.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t p-4">
        <div className="mb-3 truncate text-xs text-muted-foreground">{email ?? "Signed in"}</div>
        <LogoutButton />
      </div>
    </aside>
  );
}
