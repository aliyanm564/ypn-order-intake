"use client";

import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";

import { ackLabel, fixHint } from "@/lib/review/editing";
import { cn } from "@/lib/utils";
import { ackKey, type Flag } from "@/lib/validation";

type Props = {
  flags: Flag[];
  acknowledged: Set<string>;
  readOnly: boolean;
  onToggle: (key: string, checked: boolean) => void;
};

export function FlagsPanel({ flags, acknowledged, readOnly, onToggle }: Props) {
  if (flags.length === 0) {
    return <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">No flags. Everything checks out.</p>;
  }
  const blocking = flags.filter((f) => f.severity === "blocking");
  const ack = flags.filter((f) => f.severity === "ack");

  return (
    <div className="flex flex-col gap-2">
      {blocking.map((f, i) => (
        <div key={`b${i}`} className="flex gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-red-600" />
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-red-800">{f.message}</span>
            <span className="text-red-700">{fixHint(f)}</span>
          </div>
        </div>
      ))}
      {ack.map((f, i) => {
        const key = ackKey(f);
        const checked = acknowledged.has(key);
        return (
          <label
            key={`a${i}`}
            className={cn(
              "flex gap-2.5 rounded-lg border px-3 py-2 text-sm",
              checked ? "border-slate-200 bg-slate-50" : "border-amber-200 bg-amber-50",
              !readOnly && "cursor-pointer",
            )}
          >
            <TriangleAlertIcon className={cn("mt-0.5 size-4 shrink-0", checked ? "text-slate-400" : "text-amber-600")} />
            <span className={cn("flex-1", checked ? "text-slate-600" : "text-amber-900")}>{f.message}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={checked}
                disabled={readOnly}
                onChange={(e) => onToggle(key, e.target.checked)}
                aria-label={`Acknowledge: ${ackLabel(f)}`}
              />
              {checked ? "Acknowledged" : "Acknowledge"}
            </span>
          </label>
        );
      })}
    </div>
  );
}
