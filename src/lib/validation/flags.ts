/** Flag helpers: severity, stable keys and the Approve gate. Pure. */
import type { Flag, FlagCode, FlagSeverity } from "./types";

export const FLAG_SEVERITY: Record<FlagCode, FlagSeverity> = {
  UNKNOWN_PART: "blocking",
  DUPLICATE_PO: "blocking",
  NEW_CUSTOMER: "ack",
  PRICE_MISMATCH: "ack",
  MATH_ERROR: "ack",
  DATE_UNCLEAR: "ack",
};

export function makeFlag(
  code: FlagCode,
  message: string,
  details: Record<string, unknown>,
  where: { line?: number; field?: string } = {},
): Flag {
  return {
    code,
    severity: FLAG_SEVERITY[code],
    ...(where.line !== undefined ? { line: where.line } : {}),
    ...(where.field !== undefined ? { field: where.field } : {}),
    message,
    details,
  };
}

/**
 * Stable identity of a flag: code, plus the line number for line-level flags,
 * plus the field for the subtotal MATH_ERROR. E.g. "PRICE_MISMATCH:line=1",
 * "MATH_ERROR:subtotal", "NEW_CUSTOMER". Use it to find "the same flag" across
 * re-validations (UI state, comparisons). Acknowledgements use ackKey().
 */
export function flagKey(flag: Pick<Flag, "code" | "line" | "field">): string {
  if (flag.line !== undefined) return `${flag.code}:line=${flag.line}`;
  if (flag.code === "MATH_ERROR" && flag.field) return `${flag.code}:${flag.field}`;
  return flag.code;
}

const money = (v: unknown) => (typeof v === "number" ? v.toFixed(2) : String(v ?? ""));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v));

/**
 * What an acknowledgement was given for: the flag's identity plus the values
 * that matter. If any of them change (the operator edits the price, the date
 * or the customer name), the key changes and the old acknowledgement is stale.
 *
 *   PRICE_MISMATCH  line + PO price + list price
 *   DATE_UNCLEAR    raw date text + parsed date
 *   NEW_CUSTOMER    customer name
 *   MATH_ERROR      line (or subtotal) + the printed numbers
 */
export function ackKey(flag: Pick<Flag, "code" | "line" | "field" | "details">): string {
  const d = flag.details ?? {};
  let values: Record<string, string>;
  switch (flag.code) {
    case "PRICE_MISMATCH":
      values = { po: money(d.unit_price), list: money(d.list_price) };
      break;
    case "DATE_UNCLEAR":
      values = { raw: text(d.required_date_raw), parsed: text(d.required_date) };
      break;
    case "NEW_CUSTOMER":
      values = { name: text(d.customer_name) };
      break;
    case "MATH_ERROR":
      values =
        flag.line !== undefined
          ? { qty: text(d.qty), price: money(d.unit_price), extended: money(d.extended) }
          : { lines: money(d.lines_total), subtotal: money(d.subtotal) };
      break;
    default:
      // Blocking flags can't be acknowledged; their key is just the identity.
      values = {};
  }
  return Object.keys(values).length ? `${flagKey(flag)}|${JSON.stringify(values)}` : flagKey(flag);
}

/**
 * Approve is allowed only when there is no blocking flag and every ack flag
 * has a matching acknowledgement. An acknowledgement whose ackKey no longer
 * matches (values changed since it was given) is stale and does not count.
 */
export function canApprove(flags: Flag[], acknowledgedAckKeys: Iterable<string>): boolean {
  const acknowledged = new Set(acknowledgedAckKeys);
  return flags.every((f) => f.severity === "ack" && acknowledged.has(ackKey(f)));
}

/** Acknowledgements that no longer match any current flag (to show as stale or drop). */
export function staleAcknowledgements(flags: Flag[], acknowledgedAckKeys: Iterable<string>): string[] {
  const current = new Set(flags.map(ackKey));
  return [...new Set(acknowledgedAckKeys)].filter((k) => !current.has(k)).sort();
}
