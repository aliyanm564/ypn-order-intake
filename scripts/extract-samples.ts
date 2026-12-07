/**
 * Runs AI extraction on the sample customer POs and saves fixtures.
 *
 *   npm run extract:samples                       # all PDFs
 *   npm run extract:samples -- --only PO_03       # one (prefix match)
 *   npm run extract:samples -- --only PO_01,PO_04 # several
 *   npm run extract:samples -- --dir tests/fixtures/pdfs --only PO_INJECTION
 *
 * Writes tests/fixtures/extractions/<pdf-name>.json with the extracted data
 * and meta (model, effort, tokens, duration, cost). Each call costs money and
 * is logged to ai_calls.
 *
 * Runs under the "react-server" export condition (see package.json) so the
 * server-only extraction module can be imported from the command line.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { DEFAULT_EFFORT, extractPurchaseOrder } from "@/lib/extraction/extract";

const DEFAULT_DIR = path.join("docs", "kit", "sample_documents", "customer_pos");
const OUT_DIR = path.join("tests", "fixtures", "extractions");

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  process.loadEnvFile(".env.local");

  const dir = argValue("--dir") ?? DEFAULT_DIR;
  const only = argValue("--only")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".pdf"))
    .filter((f) => !only || only.some((prefix) => f.startsWith(prefix)))
    .sort();
  if (files.length === 0) throw new Error(`No PDFs matched in ${dir}${only ? ` for --only ${only}` : ""}`);

  mkdirSync(OUT_DIR, { recursive: true });
  const effort = process.env.ANTHROPIC_EFFORT || DEFAULT_EFFORT;
  const rows: { file: string; seconds: number; cost: number | null; tokens: string; ok: boolean }[] = [];

  for (const file of files) {
    process.stdout.write(`Extracting ${file} ... `);
    try {
      const result = await extractPurchaseOrder(readFileSync(path.join(dir, file)));
      const fixture = {
        file,
        meta: {
          model: result.model,
          effort,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          durationMs: result.durationMs,
          estimatedCostUsd: result.estimatedCostUsd,
          extractedAt: new Date().toISOString(),
        },
        data: result.data,
      };
      const out = path.join(OUT_DIR, `${path.parse(file).name}.json`);
      writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`);
      console.log(`ok (${(result.durationMs / 1000).toFixed(1)}s) -> ${out}`);
      rows.push({
        file,
        seconds: result.durationMs / 1000,
        cost: result.estimatedCostUsd,
        tokens: `${result.inputTokens} in / ${result.outputTokens} out`,
        ok: true,
      });
    } catch (err) {
      console.log(`FAILED: ${(err as Error).message}`);
      rows.push({ file, seconds: 0, cost: null, tokens: "-", ok: false });
    }
  }

  const fmtCost = (c: number | null) => (c === null ? "n/a" : `$${c.toFixed(4)}`);
  console.log(`\nSummary (effort: ${effort})`);
  for (const r of rows) {
    console.log(
      `  ${r.ok ? "OK  " : "FAIL"}  ${r.file.padEnd(40)} ${r.seconds.toFixed(1).padStart(6)}s  ${fmtCost(r.cost).padStart(9)}  ${r.tokens}`,
    );
  }
  const ok = rows.filter((r) => r.ok);
  if (ok.length) {
    const avgSec = ok.reduce((s, r) => s + r.seconds, 0) / ok.length;
    const costs = ok.map((r) => r.cost).filter((c): c is number => c !== null);
    const avgCost = costs.length ? costs.reduce((s, c) => s + c, 0) / costs.length : null;
    console.log(`  Average: ${avgSec.toFixed(1)}s, ${fmtCost(avgCost)} per PO (${ok.length} succeeded)`);
  }
  if (ok.length !== rows.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`FAILED: ${(err as Error).message}`);
  process.exitCode = 1;
});
