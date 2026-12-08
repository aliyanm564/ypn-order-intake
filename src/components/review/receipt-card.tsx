"use client";

import { CheckIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ApprovalReceipt, SystemStatus } from "@/lib/approve/receipt";
import { formatCalgaryTime } from "@/lib/intake/format";
import { cn } from "@/lib/utils";

type Props = { receipt: ApprovalReceipt; retrying: boolean; onRetry: () => void };

// Phase 7 turns these names into links to the mock-system pages.
const ROWS: { key: keyof ApprovalReceipt["systems"]; name: string }[] = [
  { key: "erp", name: "ERP" },
  { key: "crm", name: "CRM" },
  { key: "orderLog", name: "Order log" },
  { key: "folder", name: "Customer folder" },
  { key: "email", name: "Email" },
  { key: "audit", name: "Audit log" },
];

function Row({ name, status, retrying, onRetry }: { name: string; status: SystemStatus; retrying: boolean; onRetry: () => void }) {
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <span
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full",
          status.ok ? "bg-green-600 text-white" : "bg-red-600 text-white",
        )}
        aria-label={status.ok ? "done" : "not done"}
      >
        {status.ok ? <CheckIcon className="size-3" /> : <XIcon className="size-3" />}
      </span>
      <span className="w-32 shrink-0 font-medium">{name}</span>
      <span className="min-w-0 flex-1">
        <span className={cn(name === "Customer folder" && "font-mono text-xs")}>{status.label}</span>
        {!status.ok && status.error && <span className="block text-xs text-red-700">{status.error}</span>}
      </span>
      {!status.ok && status.retryable && (
        <Button size="xs" variant="outline" disabled={retrying} onClick={onRetry}>
          {retrying ? "Retrying…" : "Retry"}
        </Button>
      )}
    </li>
  );
}

export function ReceiptCard({ receipt, retrying, onRetry }: Props) {
  return (
    <section className="rounded-lg border border-green-200 bg-green-50/50 p-4 text-sm">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">
          Approved · <span className="font-mono">{receipt.soNumber}</span>
        </h2>
        <p className="text-xs text-muted-foreground">
          Approved by {receipt.approvedByEmail ?? "unknown"}
          {receipt.approvedAt && <> at {formatCalgaryTime(receipt.approvedAt)}</>}
        </p>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        Customer: {receipt.customer.name ?? receipt.customer.id} ({receipt.customer.id}
        {receipt.customer.isNew ? ", new" : ""})
      </p>
      <ul className="divide-y divide-green-100">
        {ROWS.map((r) => (
          <Row key={r.key} name={r.name} status={receipt.systems[r.key]} retrying={retrying} onRetry={onRetry} />
        ))}
      </ul>
    </section>
  );
}
