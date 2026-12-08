"use client";

import { ChevronDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { useDismiss } from "./use-dismiss";

/** "Demo" menu with Reset demo data (typed confirmation). */
export function DemoMenu() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setMenuOpen(false), []);
  useDismiss(ref, menuOpen, close);

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    if (typed !== "RESET") return;
    setPending(true);
    setError(null);
    const res = await fetch("/api/demo/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "RESET" }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setPending(false);
    if (!res.ok) {
      setError(body.error ?? "Reset failed.");
      return;
    }
    setDialogOpen(false);
    setTyped("");
    toast.success("Demo data reset. The inbox is empty.");
    router.push("/");
    router.refresh();
  }

  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" size="sm" aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen((o) => !o)}>
        Demo <ChevronDownIcon />
      </Button>
      {menuOpen && (
        <div role="menu" className="absolute right-0 z-30 mt-1 w-48 rounded-lg border bg-popover p-1 shadow-md">
          <button
            role="menuitem"
            className="w-full rounded-md px-2.5 py-1.5 text-left text-sm text-destructive hover:bg-muted"
            onClick={() => {
              setMenuOpen(false);
              setDialogOpen(true);
            }}
          >
            Reset demo data…
          </button>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(o) => !pending && setDialogOpen(o)}>
        <DialogContent showCloseButton={!pending}>
          <form onSubmit={reset} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Reset demo data?</DialogTitle>
              <DialogDescription>
                This deletes all uploaded PDFs, sales orders, CRM activity, the order log, filed PDFs, sent emails, customers created from POs,
                and the audit trail. The seeded customers, parts and price lists stay. SO numbers start again at 00001.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1.5 text-sm">
              Type <span className="font-mono font-semibold">RESET</span> to confirm
              <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type RESET to confirm" />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={typed !== "RESET" || pending}>
                {pending ? "Resetting…" : "Reset demo data"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
