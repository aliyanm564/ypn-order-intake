"use client";

import { Trash2Icon, Undo2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { LinePatch } from "@/lib/review/editing";
import { formatCad } from "@/lib/intake/format";
import { cn } from "@/lib/utils";
import type { ReviewLine, ValidatedLine } from "@/lib/validation";

import { flaggedClass } from "./field";

type Props = {
  lines: ValidatedLine[];
  currentLines: ReviewLine[];
  removed: ReviewLine[];
  flagged: Set<string>;
  readOnly: boolean;
  onChange: (line: number, patch: LinePatch) => void;
  onRemove: (line: number) => void;
  onRestore: (line: ReviewLine) => void;
};

const cell = "h-7 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-sm outline-none hover:border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 read-only:hover:border-transparent";

const numOrNull = (s: string): number | null => {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function LinesTable({ lines, currentLines, removed, flagged, readOnly, onChange, onRemove, onRestore }: Props) {
  const rows = [
    ...lines.map((l) => ({ kind: "live" as const, line: l.line, v: l })),
    ...removed.map((l) => ({ kind: "removed" as const, line: l.line, r: l })),
  ].sort((a, b) => a.line - b.line);

  return (
    <section className="rounded-lg border">
      <h2 className="px-4 pt-4 pb-2 text-sm font-semibold">Line items</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-y bg-muted/40 text-xs text-muted-foreground">
            <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:text-left [&>th]:font-medium">
              <th className="w-8">#</th>
              <th>Part as written</th>
              <th className="w-36">Matched part</th>
              <th>Description</th>
              <th className="w-16 text-right">Qty</th>
              <th className="w-14">UOM</th>
              <th className="w-24 text-right">PO price</th>
              <th className="w-20 text-right">List</th>
              <th className="w-24 text-right">Extended</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              if (row.kind === "removed") {
                const r = row.r;
                return (
                  <tr key={`r${r.line}`} className="border-b text-muted-foreground">
                    <td className="px-2 py-1.5 line-through">{r.line}</td>
                    <td className="px-2 line-through">{r.part_number_as_written ?? "-"}</td>
                    <td className="px-2 line-through">{r.part_override ?? ""}</td>
                    <td className="px-2 line-through">{r.description}</td>
                    <td className="px-2 text-right line-through">{r.qty ?? "-"}</td>
                    <td className="px-2 line-through">{r.uom}</td>
                    <td className="px-2 text-right line-through">{r.unit_price === null ? "-" : formatCad(r.unit_price)}</td>
                    <td className="px-2 text-xs" colSpan={2}>
                      Removed
                    </td>
                    <td className="px-1">
                      {!readOnly && (
                        <Button size="icon-xs" variant="ghost" title="Undo remove" onClick={() => onRestore(r)}>
                          <Undo2Icon />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              }

              const l = row.v;
              const cur = currentLines.find((c) => c.line === l.line);
              const priceDiffers = l.unit_price !== null && l.list_price !== null && l.unit_price !== l.list_price;
              const partFlagged = flagged.has(`lines[${l.line}].part`);
              return (
                <tr key={l.line} className={cn("border-b align-top", l.source === "operator" && "bg-violet-50/30")}>
                  <td className="px-2 py-1.5 text-muted-foreground">{l.line}</td>
                  <td className="px-2 py-1.5">
                    <span className="font-mono text-xs">{l.part_number_as_written ?? "-"}</span>
                    {l.mapping === "xref" && <div className="text-[11px] text-muted-foreground">customer part no.</div>}
                  </td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Matched part, line ${l.line}`}
                      className={cn(cell, "font-mono text-xs", partFlagged && flaggedClass)}
                      value={cur?.part_override ?? l.our_part_number ?? ""}
                      placeholder="unknown"
                      readOnly={readOnly}
                      onChange={(e) => onChange(l.line, { part_override: e.target.value.toUpperCase() || null })}
                    />
                    {l.mapping === "unknown" && l.suggestion && !readOnly && (
                      <Button
                        size="xs"
                        variant="outline"
                        className="mt-1"
                        onClick={() => onChange(l.line, { part_override: l.suggestion! })}
                      >
                        Use {l.suggestion}
                      </Button>
                    )}
                    {l.mapping === "override" && <div className="px-1.5 text-[11px] text-violet-700">swapped</div>}
                  </td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Description, line ${l.line}`}
                      className={cell}
                      value={l.description ?? ""}
                      readOnly={readOnly}
                      onChange={(e) => onChange(l.line, { description: e.target.value || null })}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Quantity, line ${l.line}`}
                      type="number"
                      min="0"
                      step="any"
                      className={cn(cell, "text-right tabular-nums")}
                      value={l.qty ?? ""}
                      readOnly={readOnly}
                      onChange={(e) => onChange(l.line, { qty: numOrNull(e.target.value) })}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`UOM, line ${l.line}`}
                      className={cell}
                      value={l.uom ?? ""}
                      readOnly={readOnly}
                      onChange={(e) => onChange(l.line, { uom: e.target.value || null })}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`PO price, line ${l.line}`}
                      type="number"
                      min="0"
                      step="0.01"
                      className={cn(
                        cell,
                        "text-right tabular-nums",
                        priceDiffers && "bg-amber-50",
                        flagged.has(`lines[${l.line}].unit_price`) && flaggedClass,
                      )}
                      value={l.unit_price ?? ""}
                      readOnly={readOnly}
                      onChange={(e) => onChange(l.line, { unit_price: numOrNull(e.target.value) })}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                    {l.list_price === null ? "-" : formatCad(l.list_price)}
                  </td>
                  <td
                    className={cn(
                      "px-2 py-1.5 text-right tabular-nums",
                      flagged.has(`lines[${l.line}].extended`) && "bg-yellow-50",
                    )}
                    title={l.extended.source === "computed" ? "Calculated: qty x PO price" : "As printed"}
                  >
                    {l.extended.value === null ? "-" : formatCad(l.extended.value)}
                  </td>
                  <td className="px-1 py-1">
                    {!readOnly && (
                      <Button size="icon-xs" variant="ghost" title="Remove line" onClick={() => onRemove(l.line)}>
                        <Trash2Icon />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
