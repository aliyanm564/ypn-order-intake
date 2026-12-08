"use client";

import { CheckIcon, XIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { ApprovalReceipt, SystemStatus } from "@/lib/approve/receipt";
import { formatCalgaryTime } from "@/lib/intake/format";
import { cn } from "@/lib/utils";

type Props = { receipt: ApprovalReceipt; retrying: boolean; onRetry: () => void };

const ROWS: { key: keyof ApprovalReceipt["systems"]; name: string; href: (r: ApprovalReceipt) => string }[] = [
  { key: "erp", name: "ERP", href: (r) => `/erp/${r.soNumber}` },
  { key: "crm", name: "CRM", href: (r) => `/crm/${r.customer.id}` },
  { key: "orderLog", name: "Order log", href: () => "/order-log" },
  { key: "folder", name: "Customer folder", href: (r) => `/folders#${r.customer.id}` },
  { key: "email", name: "Email", href: (r) => (r.outboxEmailId ? `/outbox/${r.outboxEmailId}` : "/outbox") },
  { key: "audit", name: "Audit log", href: (r) => `/activity?doc=${r.documentId}` },
];

function Row({
  name,
  href,
  status,
  retrying,
  onRetry,
}: {
  name: string;
  href: string;
  status: SystemStatus;
  retrying: boolean;
  onRetry: () => void;
}) {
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
      <Link href={href} className="w-32 shrink-0 font-medium text-primary hover:underline">
        {name}
      </Link>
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
          <Row key={r.key} name={r.name} href={r.href(receipt)} status={receipt.systems[r.key]} retrying={retrying} onRetry={onRetry} />
        ))}
      </ul>
    </section>
  );
}
