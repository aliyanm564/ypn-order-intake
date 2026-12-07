import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUS: Record<string, { label: string; className: string }> = {
  received: { label: "Received", className: "bg-slate-100 text-slate-700" },
  extracting: { label: "Reading with AI", className: "bg-blue-50 text-blue-800" },
  needs_review: { label: "Needs review", className: "bg-amber-50 text-amber-800" },
  approved: { label: "Approved", className: "bg-green-50 text-green-800" },
  rejected: { label: "Rejected", className: "bg-slate-100 text-slate-500" },
  error: { label: "Error", className: "bg-red-50 text-red-700" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, className: "bg-slate-100 text-slate-700" };
  return <Badge className={cn("border-transparent", s.className)}>{s.label}</Badge>;
}

/** Blocking flags in red, flags still to acknowledge in amber. */
export function FlagCounts({ blocking, needsAck }: { blocking: number; needsAck: number }) {
  if (blocking === 0 && needsAck === 0) return <span className="text-muted-foreground">-</span>;
  return (
    <span className="flex gap-1.5">
      {blocking > 0 && (
        <Badge className="border-transparent bg-red-600 text-white" title="Blocking flags">
          {blocking} blocking
        </Badge>
      )}
      {needsAck > 0 && (
        <Badge className="border-transparent bg-amber-100 text-amber-900" title="Flags to acknowledge">
          {needsAck} to check
        </Badge>
      )}
    </span>
  );
}
