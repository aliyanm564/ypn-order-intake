"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { formatCalgaryDateTime } from "@/lib/intake/format";
import { diffRows } from "@/lib/systems/diff-render";
import { actionLabel, isFailureAction } from "@/lib/systems/labels";
import { cn } from "@/lib/utils";

export type ActivityRow = {
  id: number;
  at: string;
  actor_email: string | null;
  action: string;
  intake_document_id: string | null;
  details: unknown;
};

function Details({ row }: { row: ActivityRow }) {
  if (row.action === "fields_edited") {
    const rows = diffRows(row.details);
    if (rows.length > 0) {
      return (
        <table className="w-full max-w-3xl text-xs">
          <thead className="text-muted-foreground">
            <tr className="[&>th]:py-1 [&>th]:pr-4 [&>th]:text-left [&>th]:font-medium">
              <th>Field</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t align-top [&>td]:py-1 [&>td]:pr-4">
                <td className="font-medium">{r.field}</td>
                <td className="text-red-700 line-through decoration-red-300">{r.before}</td>
                <td className="text-green-800">{r.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
  }
  return <pre className="max-h-96 overflow-auto rounded-md bg-muted/50 p-3 text-xs">{JSON.stringify(row.details, null, 2)}</pre>;
}

/** Audit entries, newest first; each row expands to its details. */
export function ActivityList({ rows, docLabels, filtered }: { rows: ActivityRow[]; docLabels: Record<string, string>; filtered: boolean }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ul className="divide-y rounded-lg border text-sm">
      {rows.map((r) => {
        const expanded = open.has(r.id);
        return (
          <li key={r.id}>
            <button
              className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/40"
              aria-expanded={expanded}
              onClick={() => toggle(r.id)}
            >
              <ChevronRightIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-90")} />
              <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">#{r.id}</span>
              <span className="w-44 shrink-0 text-xs whitespace-nowrap text-muted-foreground">{formatCalgaryDateTime(r.at)}</span>
              <span className="w-52 shrink-0 truncate text-xs" title={r.actor_email ?? "System"}>
                {r.actor_email ?? <span className="text-muted-foreground">System</span>}
              </span>
              <span className={cn("flex-1 font-medium", isFailureAction(r.action) && "text-red-700")}>{actionLabel(r.action)}</span>
              {r.intake_document_id && !filtered && (
                <Link
                  href={`/activity?doc=${r.intake_document_id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="shrink-0 text-xs text-primary hover:underline"
                >
                  {docLabels[r.intake_document_id] ?? "document"}
                </Link>
              )}
            </button>
            {expanded && (
              <div className="flex flex-col gap-2 border-t bg-muted/10 px-3 py-3 pl-12">
                <Details row={r} />
                {r.intake_document_id && (
                  <Link href={`/review/${r.intake_document_id}`} className="w-fit text-xs text-primary hover:underline">
                    Open the document
                  </Link>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
