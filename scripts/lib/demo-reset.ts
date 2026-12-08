/**
 * Shared demo-reset helpers for the command-line scripts. The reset itself
 * lives in src/lib/demo/reset.ts (also used by the in-app reset).
 */
import { createInterface } from "node:readline/promises";

export { emptyBucket, resetDemo } from "../../src/lib/demo/reset";

/** Asks the user to type `reset`. Returns false when not run in a terminal. */
export async function confirmReset(intro: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.error("Not an interactive terminal. Re-run with --yes to skip the prompt.");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `${intro}\nThis deletes ALL uploaded PDFs, filed copies, orders, emails, AI-call and audit records.\n` +
      "Seed data is kept. Type 'reset' to continue: ",
  );
  rl.close();
  return answer.trim().toLowerCase() === "reset";
}
