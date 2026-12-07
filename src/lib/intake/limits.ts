/**
 * Pure counting rules for the upload rate limit and the daily AI cap.
 * The routes do the counting queries; these decide what the counts mean.
 */

export const UPLOAD_RATE_LIMIT = 10;
export const UPLOAD_RATE_WINDOW_MS = 10 * 60 * 1000;
export const BUSINESS_TIME_ZONE = "America/Edmonton";

/** Start of the rate-limit window: uploads at or after this time count. */
export function uploadWindowStart(now: Date): Date {
  return new Date(now.getTime() - UPLOAD_RATE_WINDOW_MS);
}

/** True when the user already has the maximum number of uploads in the window. */
export function isUploadRateLimited(uploadsInWindow: number, limit = UPLOAD_RATE_LIMIT): boolean {
  return uploadsInWindow >= limit;
}

/** True when today's AI calls have used up the daily limit. */
export function isDailyCapReached(aiCallsToday: number, dailyLimit: number): boolean {
  return aiCallsToday >= dailyLimit;
}

/** Wall-clock parts of an instant in a time zone. */
function zonedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** Offset (ms) of the time zone from UTC at an instant: local wall clock minus UTC. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The UTC instant of midnight that starts the current day in the business
 * time zone (Calgary). DST-safe: Alberta switches at 02:00, so local
 * midnight always exists exactly once.
 */
export function businessDayStartUtc(now: Date, timeZone = BUSINESS_TIME_ZONE): Date {
  const { year, month, day } = zonedParts(now, timeZone);
  const midnightAsUtc = Date.UTC(year, month - 1, day);
  // First guess with the offset at "now", then correct with the offset at the guess.
  let guess = midnightAsUtc - zoneOffsetMs(now, timeZone);
  guess = midnightAsUtc - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}
