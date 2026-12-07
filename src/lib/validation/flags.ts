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
 * Stable identity of a flag, used to record acknowledgements:
 * code, plus the line number for line-level flags, plus the field for
 * order-level flags that have one. E.g. "PRICE_MISMATCH:line=1",
 * "MATH_ERROR:subtotal", "NEW_CUSTOMER".
 */
export function flagKey(flag: Pick<Flag, "code" | "line" | "field">): string {
  if (flag.line !== undefined) return `${flag.code}:line=${flag.line}`;
  if (flag.code === "MATH_ERROR" && flag.field) return `${flag.code}:${flag.field}`;
  return flag.code;
}

/**
 * Approve is allowed only when there is no blocking flag and every ack flag
 * has been acknowledged.
 */
export function canApprove(flags: Flag[], acknowledgedFlagKeys: Iterable<string>): boolean {
  const acknowledged = new Set(acknowledgedFlagKeys);
  return flags.every((f) => f.severity === "ack" && acknowledged.has(flagKey(f)));
}
