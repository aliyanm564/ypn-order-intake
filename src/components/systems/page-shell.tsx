import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Lists are capped for the demo: fetch LIST_CAP + 1 rows to know whether there are more. */
export const LIST_CAP = 200;

type ShellProps = {
  title: React.ReactNode;
  description: string;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  children: React.ReactNode;
};

/** Page title, a one-line plain-language explanation, then the content. */
export function PageShell({ title, description, back, actions, children }: ShellProps) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          {back && (
            <Link href={back.href} className="w-fit text-xs text-muted-foreground hover:text-foreground">
              ← {back.label}
            </Link>
          )}
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">{children}</div>;
}

export function CapNote({ shown }: { shown: number }) {
  return <p className="text-xs text-muted-foreground">Showing the newest {shown}. Older entries are not shown in this demo.</p>;
}

export function Loading() {
  return <p className="text-sm text-muted-foreground">Loading…</p>;
}

/** Splits "LIST_CAP + 1" rows into the rows to show and whether more exist. */
export function capped<T>(rows: T[] | null | undefined): { rows: T[]; more: boolean } {
  const all = rows ?? [];
  return { rows: all.slice(0, LIST_CAP), more: all.length > LIST_CAP };
}

const EMAIL_STATUS: Record<string, string> = {
  pending: "bg-slate-100 text-slate-700",
  sent: "bg-green-50 text-green-800",
  failed: "bg-red-50 text-red-700",
};

export function EmailStatusBadge({ status }: { status: string }) {
  return <Badge className={cn("border-transparent capitalize", EMAIL_STATUS[status] ?? EMAIL_STATUS.pending)}>{status}</Badge>;
}

/** A label/value pair for detail pages. */
export function Detail({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words whitespace-pre-line">{children ?? "-"}</dd>
    </div>
  );
}
