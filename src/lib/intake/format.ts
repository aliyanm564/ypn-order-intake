/** Display formatting for the inbox. Pure. */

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
