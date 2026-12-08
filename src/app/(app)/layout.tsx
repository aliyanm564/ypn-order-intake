import Link from "next/link";
import { Suspense } from "react";

import { DemoMenu } from "@/components/nav/demo-menu";
import { TopNav, TopNavFallback } from "@/components/nav/top-nav";
import { SignOutButton } from "@/components/sign-out-button";
import { getCurrentUser } from "@/lib/auth/server";

/** App shell for signed-in pages. The proxy has already sent signed-out visitors to /login. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="flex h-14 w-full items-center gap-4 px-4">
          <Link href="/" className="shrink-0 font-semibold text-primary">
            Prairieforge Order Intake
          </Link>
          <Suspense fallback={<TopNavFallback />}>
            <TopNav />
          </Suspense>
          <div className="ml-auto flex shrink-0 items-center gap-1 text-sm">
            <DemoMenu />
            <Suspense fallback={<span className="text-muted-foreground">…</span>}>
              <CurrentUserEmail />
            </Suspense>
            <SignOutButton />
          </div>
        </div>
      </header>
      {/* Pages set their own width: lists are centred, the review screen uses the full width. */}
      <main className="flex min-h-0 w-full flex-1 flex-col">{children}</main>
    </div>
  );
}

async function CurrentUserEmail() {
  const user = await getCurrentUser();
  return (
    <span className="hidden max-w-48 truncate px-2 text-muted-foreground xl:inline" title={user?.email ?? undefined}>
      {user?.email ?? ""}
    </span>
  );
}
