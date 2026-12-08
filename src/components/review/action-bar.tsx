"use client";

import { CheckCircle2Icon, CircleAlertIcon, Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";

export type SaveState = "idle" | "saving" | "saved" | "error";

type Props = {
  blockers: string[];
  saveState: SaveState;
  saveError: string | null;
  onReject: () => void;
};

/** Sticky bottom bar. Approve stays disabled in Phase 5; Phase 6 wires it up. */
export function ActionBar({ blockers, saveState, saveError, onReject }: Props) {
  return (
    <div className="sticky bottom-0 z-10 border-t bg-background/95 px-6 py-3 backdrop-blur">
      {blockers.length > 0 ? (
        <div className="mb-2 text-xs">
          <span className="font-medium">Before approving:</span>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground">
            {blockers.map((b) => (
              <li key={b} className="flex items-center gap-1">
                <CircleAlertIcon className="size-3 text-amber-600" />
                {b}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mb-2 flex items-center gap-1 text-xs text-green-700">
          <CheckCircle2Icon className="size-3.5" /> Ready to approve: enabled in the next phase.
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button disabled title={blockers.length ? blockers.join("\n") : "Ready to approve: enabled in the next phase"}>
          Approve
        </Button>
        <Button variant="outline" onClick={onReject}>
          Reject
        </Button>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
          {saveState === "saving" && (
            <>
              <Loader2Icon className="size-3.5 animate-spin" /> Saving…
            </>
          )}
          {saveState === "saved" && (
            <>
              <CheckCircle2Icon className="size-3.5 text-green-600" /> Saved
            </>
          )}
          {saveState === "error" && <span className="text-destructive">Error: {saveError ?? "not saved"}</span>}
        </span>
      </div>
    </div>
  );
}
