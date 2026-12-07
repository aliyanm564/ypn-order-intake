/**
 * Field-level before/after diff, for the activity log. Pure.
 * Line arrays (objects with a numeric `line`) are matched by line number, so
 * removing line 2 shows up as one removal, not as every later line changing.
 */

export type FieldChange = { field: string; before: unknown; after: unknown };

type Plain = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isLineArray = (v: unknown): v is { line: number }[] =>
  Array.isArray(v) && v.every((item) => isPlainObject(item) && typeof item.line === "number");

function walk(path: string, before: unknown, after: unknown, out: FieldChange[]): void {
  if (Object.is(before, after)) return;

  if (isLineArray(before) && isLineArray(after)) {
    const lines = [...new Set([...before.map((l) => l.line), ...after.map((l) => l.line)])].sort((a, b) => a - b);
    for (const n of lines) {
      const b = before.find((l) => l.line === n);
      const a = after.find((l) => l.line === n);
      const p = `${path}[line=${n}]`;
      if (!b || !a) out.push({ field: p, before: b ?? null, after: a ?? null });
      else walk(p, b, a, out);
    }
    return;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      walk(`${path}[${i}]`, i < before.length ? before[i] : null, i < after.length ? after[i] : null, out);
    }
    return;
  }

  if (isPlainObject(before) && isPlainObject(after)) {
    for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
      walk(path ? `${path}.${key}` : key, before[key] ?? null, after[key] ?? null, out);
    }
    return;
  }

  out.push({ field: path, before: before ?? null, after: after ?? null });
}

/** Every changed field between two values, as { field, before, after }, in a stable order. */
export function diffFields(before: unknown, after: unknown): FieldChange[] {
  const out: FieldChange[] = [];
  walk("", before, after, out);
  return out;
}
