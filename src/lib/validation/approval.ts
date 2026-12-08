/**
 * What stands between a validated order and Approve. Pure.
 * canApprove() is true exactly when approvalBlockers() is empty.
 */
import { ackKey } from "./flags";
import type { Flag, ValidatedOrder } from "./types";

type ApprovalInput = Pick<ValidatedOrder, "flags" | "totals" | "lines"> & Partial<Pick<ValidatedOrder, "fields" | "customer">>;

function blockingReason(flag: Flag): string {
  const d = flag.details ?? {};
  switch (flag.code) {
    case "UNKNOWN_PART": {
      const part = (d.part_override ?? d.part_number_as_written) as string | null | undefined;
      return part ? `Line ${flag.line}: unknown part ${part}` : `Line ${flag.line}: no part number`;
    }
    case "DUPLICATE_PO":
      return d.po_number ? `Duplicate PO ${String(d.po_number)}: reject this document` : "Duplicate PO: reject this document";
    default:
      return flag.message;
  }
}

function ackReason(flag: Flag): string {
  const d = flag.details ?? {};
  switch (flag.code) {
    case "PRICE_MISMATCH":
      return `Acknowledge: price on line ${flag.line}`;
    case "DATE_UNCLEAR":
      return "Acknowledge: required date";
    case "NEW_CUSTOMER":
      return d.customer_name ? `Acknowledge: new customer ${String(d.customer_name)}` : "Acknowledge: new customer";
    case "MATH_ERROR":
      return flag.line !== undefined ? `Acknowledge: math on line ${flag.line}` : "Acknowledge: subtotal doesn't add up";
    default:
      return `Acknowledge: ${flag.message}`;
  }
}

/**
 * Human-readable reasons Approve is not allowed yet, in the order to fix them:
 * blocking flags, then order-level gaps (no lines, no tax), then flags still
 * to acknowledge. An acknowledgement only counts if its ackKey still matches.
 */
export function approvalBlockers(validated: ApprovalInput, acknowledgedAckKeys: Iterable<string>): string[] {
  const acknowledged = new Set(acknowledgedAckKeys);
  const reasons: string[] = [];

  for (const f of validated.flags) if (f.severity === "blocking") reasons.push(blockingReason(f));

  // Values the ERP order, the new customer record and the confirmation email can't do without.
  if (validated.fields && !validated.fields.po_number.value?.trim()) reasons.push("Enter the PO number");
  if (validated.customer?.kind === "new" && !validated.customer.proposed.name?.trim()) {
    reasons.push("Enter the new customer's name");
  }
  if (validated.fields && !validated.fields.buyer_email.value?.trim()) reasons.push("Add a buyer email for the confirmation");

  if (validated.lines.length === 0) reasons.push("The order has no lines");
  else if (validated.totals.tax === null) {
    reasons.push(
      validated.totals.subtotal.value === null
        ? "Subtotal can't be calculated: check line quantities and prices"
        : "Choose a province for tax",
    );
  }

  for (const f of validated.flags) {
    if (f.severity === "ack" && !acknowledged.has(ackKey(f))) reasons.push(ackReason(f));
  }
  return reasons;
}

/**
 * Approve is allowed only with no blocking flag, every ack flag acknowledged
 * (with a key that still matches), at least one line, and a tax amount.
 */
export function canApprove(validated: ApprovalInput, acknowledgedAckKeys: Iterable<string>): boolean {
  return approvalBlockers(validated, acknowledgedAckKeys).length === 0;
}
