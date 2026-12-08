"use client";

import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { customerFolderPath } from "@/lib/approve/helpers";
import { formatCad } from "@/lib/intake/format";
import type { ValidatedOrder } from "@/lib/validation";
import { customerFolderPath as folderForName } from "@/lib/validation/text";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  validated: ValidatedOrder;
  redirectTo: string;
  approving: boolean;
  onConfirm: () => void;
};

/** Lists exactly what Approve will do before it does it. */
export function ApproveDialog({ open, onOpenChange, validated, redirectTo, approving, onConfirm }: Props) {
  const c = validated.customer;
  const name = c.kind === "matched" ? c.record.name : (c.proposed.name ?? "new customer");
  const folder = c.kind === "matched" ? c.record.folder : (c.proposed.folder ?? folderForName(name));
  const po = validated.fields.po_number.value ?? "";
  const path = customerFolderPath({ folder }, po).displayPath;

  return (
    <Dialog open={open} onOpenChange={(o) => !approving && onOpenChange(o)}>
      <DialogContent showCloseButton={!approving}>
        <DialogHeader>
          <DialogTitle>Approve PO {po}?</DialogTitle>
          <DialogDescription>
            {name} · {formatCad(validated.totals.total)} incl. tax. This writes to every system at once:
          </DialogDescription>
        </DialogHeader>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>Create a sales order in the ERP (SO number assigned now)</li>
          <li>
            Add a CRM entry{c.kind === "new" && <> and create the new customer <span className="font-medium">{name}</span></>}
          </li>
          <li>Write a row to the order log</li>
          <li>
            File the PDF to <span className="font-mono text-xs">{path}</span>
          </li>
          <li>
            Email the confirmation to <span className="font-medium">{redirectTo}</span> (demo mode), originally{" "}
            <span className="font-medium">{validated.fields.buyer_email.value ?? "no buyer email"}</span>
          </li>
          <li>Record it in the audit log</li>
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={approving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={approving} onClick={onConfirm}>
            {approving ? (
              <>
                <Loader2Icon className="animate-spin" /> Approving…
              </>
            ) : (
              "Approve"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
