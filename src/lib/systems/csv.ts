/** CSV export built in the browser. RFC 4180 quoting; pure. */

export type CsvColumn<T> = { header: string; value: (row: T) => string | number | null | undefined };

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CRLF line endings; starts with a UTF-8 BOM so Excel shows accents correctly. */
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(","), ...rows.map((r) => columns.map((c) => csvCell(c.value(r))).join(","))];
  return `﻿${lines.join("\r\n")}\r\n`;
}
