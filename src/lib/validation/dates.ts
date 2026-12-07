/**
 * Recognizes a raw date text that is exactly ONE unambiguous calendar date.
 * "2026-12-12", "Dec 12, 2026", "12 décembre 2026" -> "2026-12-12".
 * "ASAP - before Dec 15", "Dec 15" (no year), "03/04/2027" (day/month order
 * unknown) -> null.
 */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janv: 1, janvier: 1,
  feb: 2, february: 2, fev: 2, fevr: 2, fevrier: 2,
  mar: 3, march: 3, mars: 3,
  apr: 4, april: 4, avr: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juin: 6,
  jul: 7, july: 7, juil: 7, juillet: 7,
  aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
};

function isoIfValid(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

export function parseSingleDate(raw: string | null): string | null {
  if (!raw) return null;
  const text = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\.$/, "");

  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (m) return isoIfValid(+m[1], +m[2], +m[3]);

  // Month D, YYYY  /  Month D YYYY
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(text);
  if (m && MONTHS[m[1]]) return isoIfValid(+m[3], MONTHS[m[1]], +m[2]);

  // D Month YYYY  /  1er janvier 2027
  m = /^(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/.exec(text);
  if (m && MONTHS[m[2]]) return isoIfValid(+m[3], MONTHS[m[2]], +m[1]);

  // D/M/YYYY or M/D/YYYY: only unambiguous when one part can't be a month.
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    if (a > 12 && b <= 12) return isoIfValid(+m[3], b, a);
    if (b > 12 && a <= 12) return isoIfValid(+m[3], a, b);
    if (a === b) return isoIfValid(+m[3], a, b);
    return null;
  }

  return null;
}
