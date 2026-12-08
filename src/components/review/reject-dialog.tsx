"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { controlClass } from "./field";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReject: (reason: string) => Promise<string | null>;
};

/** Reject needs a reason. onReject returns an error message, or null on success. */
export function RejectDialog({ open, onOpenChange, onReject }: Props) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setError("Enter a reason.");
      return;
    }
    setPending(true);
    const err = await onReject(reason.trim());
    setPending(false);
    if (err) setError(err);
    else {
      setReason("");
      setError(null);
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Reject this document?</DialogTitle>
            <DialogDescription>Nothing is entered into any system. The reason is saved in the audit log.</DialogDescription>
          </DialogHeader>
          <textarea
            autoFocus
            rows={3}
            placeholder="e.g. Duplicate of PO already entered"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(controlClass, "py-2")}
            aria-label="Reason for rejecting"
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Rejecting…" : "Reject"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
