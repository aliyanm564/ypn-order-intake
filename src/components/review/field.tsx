"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { FieldSource } from "@/lib/validation";

export const controlClass =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 read-only:bg-muted/40 disabled:bg-muted/40";

export const flaggedClass = "bg-yellow-50 border-yellow-400";

const TAGS: Record<FieldSource, { label: string; className: string }> = {
  pdf: { label: "PDF", className: "bg-slate-100 text-slate-600" },
  crm: { label: "From CRM", className: "bg-blue-50 text-blue-700" },
  operator: { label: "Edited", className: "bg-violet-50 text-violet-700" },
  computed: { label: "Calculated", className: "bg-slate-100 text-slate-600" },
};

export function SourceTag({ source, original, label }: { source: FieldSource; original?: string | null; label?: string }) {
  const tag = TAGS[source];
  return (
    <span
      className={cn("rounded px-1.5 py-px text-[10px] font-medium uppercase tracking-wide", tag.className, source === "operator" && "cursor-help")}
      title={source === "operator" ? `Original: ${original === null || original === undefined || original === "" ? "(blank)" : original}` : undefined}
    >
      {label ?? tag.label}
    </span>
  );
}

type FieldProps = {
  id: string;
  label: string;
  value: string | null;
  source: FieldSource;
  original?: string | null;
  sourceLabel?: string;
  flagged?: boolean;
  readOnly?: boolean;
  multiline?: boolean;
  type?: "text" | "email" | "date" | "tel";
  hint?: React.ReactNode;
  className?: string;
  onChange: (value: string | null) => void;
};

/** A labelled, editable header field with its source tag and optional hint line. */
export function Field({
  id,
  label,
  value,
  source,
  original,
  sourceLabel,
  flagged,
  readOnly,
  multiline,
  type = "text",
  hint,
  className,
  onChange,
}: FieldProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
        <SourceTag source={source} original={original} label={sourceLabel} />
      </div>
      {multiline ? (
        <textarea
          id={id}
          rows={2}
          value={value ?? ""}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          className={cn(controlClass, "resize-y py-1.5", flagged && flaggedClass)}
        />
      ) : (
        <Input
          id={id}
          type={type}
          value={value ?? ""}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          className={cn("read-only:bg-muted/40", flagged && flaggedClass)}
        />
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
