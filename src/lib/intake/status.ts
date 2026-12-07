/**
 * Intake document statuses and the rules for moving between them in
 * Phase 4. Approve / reject (Phase 5-6) are not handled here.
 */

export const INTAKE_STATUSES = ["received", "extracting", "needs_review", "approved", "rejected", "error"] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

/** Statuses the process route may start from: a fresh upload, or a retry after an error. */
export const PROCESSABLE_STATUSES = ["received", "error"] as const satisfies readonly IntakeStatus[];

/** Statuses that mean "work is still happening"; the inbox polls while any row has one. */
export const IN_PROGRESS_STATUSES = ["received", "extracting"] as const satisfies readonly IntakeStatus[];

export function canProcess(status: string): boolean {
  return (PROCESSABLE_STATUSES as readonly string[]).includes(status);
}

export function isInProgress(status: string): boolean {
  return (IN_PROGRESS_STATUSES as readonly string[]).includes(status);
}

/** A "received" row whose upload never finished (or whose process call never came). */
export const STALE_RECEIVED_MS = 10 * 60 * 1000;
/** An "extracting" row whose function was killed (maxDuration is 60s). */
export const STALE_EXTRACTING_MS = 3 * 60 * 1000;

export const STALE_RECEIVED_MESSAGE = "The upload did not finish. Upload the file again.";
export const STALE_EXTRACTING_MESSAGE = "Processing was interrupted. Retry.";

/**
 * Decides whether a row is stuck and should be moved to error.
 * `since` is when the row entered its current status: received_at for
 * "received", the latest extraction_started time for "extracting".
 */
export function staleErrorMessage(status: string, since: Date | null, now: Date): string | null {
  if (!since) return null;
  const age = now.getTime() - since.getTime();
  if (status === "received" && age > STALE_RECEIVED_MS) return STALE_RECEIVED_MESSAGE;
  if (status === "extracting" && age > STALE_EXTRACTING_MS) return STALE_EXTRACTING_MESSAGE;
  return null;
}
