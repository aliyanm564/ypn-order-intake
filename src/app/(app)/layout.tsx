import Link from "next/link";
import { Suspense } from "react";

import { SignOutButton } from "@/components/sign-out-button";
import { getCurrentUser } from "@/lib/auth/server";

/** App shell for signed-in pages. The proxy has already sent signed-out visitors to /login. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4">
          <Link href="/" className="font-semibold text-primary">
            Prairieforge Order Intake
          </Link>
          {/* Phase 6 adds the mock-system pages (ERP, CRM, order log, folders, outbox) here. */}
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/" className="text-muted-foreground hover:text-foreground">
              Inbox
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <Suspense fallback={<span className="text-muted-foreground">…</span>}>
              <CurrentUserEmail />
            </Suspense>
            <SignOutButton />
          </div>
        </div>
      </header>
      {/* Pages set their own width: the inbox is centred, the review screen uses the full width. */}
      <main className="flex min-h-0 w-full flex-1 flex-col">{children}</main>
    </div>
  );
}

async function CurrentUserEmail() {
  const user = await getCurrentUser();
  return <span className="text-muted-foreground">{user?.email ?? ""}</span>;
}
