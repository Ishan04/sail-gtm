import Link from "next/link";
import { Crosshair } from "lucide-react";
import { AppSidebar } from "@/components/app-sidebar";
import { requireWorkspace } from "@/lib/workspace";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { workspace, user } = await requireWorkspace();

  return (
    <div className="min-h-screen bg-background">
      <div className="flex min-h-screen">
        <AppSidebar workspaceName={workspace.name} email={user.email} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between border-b px-4 py-3 lg:hidden">
            <Link href="/today" className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex size-7 items-center justify-center rounded-md bg-foreground text-background">
                <Crosshair className="size-3.5" />
              </span>
              GTM Outbound OS
            </Link>
            <nav className="flex gap-3 text-xs text-muted-foreground">
              <Link href="/accounts">Accounts</Link>
              <Link href="/people">People</Link>
            </nav>
          </div>
          <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
