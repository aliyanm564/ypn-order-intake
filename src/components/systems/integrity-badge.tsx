"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

type Verify = { valid?: boolean; rows_checked?: number; first_bad_id?: number; reason?: string; error?: string };

/** Checks the audit trail's hash chain (GET /api/activity/verify). */
export function IntegrityBadge() {
  const [result, setResult] = useState<Verify | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/activity/verify", { cache: "no-store" })
      .then((r) => r.json() as Promise<Verify>)
      .catch(() => ({ error: "Could not check" }))
      .then((v) => !cancelled && setResult(v));
    return () => {
      cancelled = true;
    };
  }, []);

  const base = "rounded-full border px-3 py-1 text-xs font-medium";
  if (!result) return <span className={cn(base, "text-muted-foreground")}>Checking audit trail…</span>;
  if (result.error || result.valid === undefined) return <span className={cn(base, "text-muted-foreground")}>Couldn&apos;t check the audit trail</span>;
  if (result.valid) {
    return (
      <span className={cn(base, "border-green-200 bg-green-50 text-green-800")}>
        Audit trail intact ✓ ({result.rows_checked} {result.rows_checked === 1 ? "entry" : "entries"})
      </span>
    );
  }
  return (
    <span className={cn(base, "border-red-200 bg-red-50 text-red-700")} title={result.reason}>
      Problem found at entry #{result.first_bad_id}
    </span>
  );
}
