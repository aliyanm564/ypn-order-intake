/**
 * The validation rules run in the browser too, so src/lib/validation must not
 * pull in server-only code or I/O. Only load-ref-data.ts (the database
 * loader) may, and the public index must not re-export it.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const DIR = path.join("src", "lib", "validation");
const FORBIDDEN = [/["']server-only["']/, /["']node:/, /@\/lib\/supabase/, /@\/lib\/env/, /@anthropic-ai\/sdk/, /\bfetch\(/, /Date\.now\(|new Date\(\)|Math\.random\(/];

describe("src/lib/validation is browser-safe and deterministic", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".ts") && f !== "load-ref-data.ts");

  it.each(files)("%s has no server-only imports, I/O, clock or randomness", (file) => {
    const source = readFileSync(path.join(DIR, file), "utf8");
    for (const pattern of FORBIDDEN) expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
  });

  it("index.ts does not export the server-only loader", () => {
    expect(readFileSync(path.join(DIR, "index.ts"), "utf8")).not.toMatch(/load-ref-data/);
  });
});
