/** Display formatting (Calgary time, CAD). Pure. */

const calgaryTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

/** "Dec 7, 2:05 p.m." in Calgary time. */
export function formatCalgaryTime(iso: string): string {
  return calgaryTime.format(new Date(iso));
}

export function formatCad(amount: number | null): string {
  return amount === null ? "-" : cad.format(amount);
}

const calgaryDateTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 7, 2026, 2:05 p.m." in Calgary time. */
export function formatCalgaryDateTime(iso: string): string {
  return calgaryDateTime.format(new Date(iso));
}

/** A calendar date ("2026-12-12") as "Dec 12, 2026", with no time-zone shift. */
export function formatDate(isoDate: string | null): string {
  const m = isoDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate) : null;
  if (!m) return "-";
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

/** Numbers from Postgres numeric columns arrive as numbers or strings. */
export function formatCadValue(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === "") return "-";
  const n = typeof amount === "number" ? amount : Number(amount);
  return Number.isFinite(n) ? formatCad(n) : "-";
}
