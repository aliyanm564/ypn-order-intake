"use client";

import { MenuIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { isActive, NAV_ITEMS } from "./nav-items";
import { useDismiss } from "./use-dismiss";

/** Links across the top on wide screens; a Menu button below xl. The current page is highlighted. */
export function TopNav() {
  return <TopNavView pathname={usePathname()} />;
}

/** Same links without a highlight, while the path isn't known yet (Suspense fallback). */
export function TopNavFallback() {
  return <TopNavView pathname="" />;
}

function TopNavView({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  const link = (item: (typeof NAV_ITEMS)[number], mobile: boolean) => {
    const active = isActive(item.href, pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={close}
        aria-current={active ? "page" : undefined}
        className={cn(
          "rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors",
          active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          mobile && "block",
        )}
      >
        {item.label}
      </Link>
    );
  };

  return (
    <>
      <nav aria-label="Main" className="hidden items-center gap-0.5 xl:flex">
        {NAV_ITEMS.map((i) => link(i, false))}
      </nav>
      <div ref={ref} className="relative xl:hidden">
        <Button variant="outline" size="sm" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
          <MenuIcon /> {NAV_ITEMS.find((i) => isActive(i.href, pathname))?.label ?? "Menu"}
        </Button>
        {open && (
          <nav aria-label="Main" className="absolute left-0 z-30 mt-1 flex w-56 flex-col gap-0.5 rounded-lg border bg-popover p-1 shadow-md">
            {NAV_ITEMS.map((i) => link(i, true))}
          </nav>
        )}
      </div>
    </>
  );
}
