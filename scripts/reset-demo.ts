/**
 * Resets the demo: deletes every object in the storage buckets, then calls
 * reset_demo(), which clears workflow, mock-system, AI-call and audit tables,
 * removes intake-created customers and restarts SO numbering. Seed data stays.
 *
 *   npm run db:reset-demo           # asks for confirmation
 *   npm run db:reset-demo -- --yes  # no prompt
 */
import { createScriptAdminClient } from "./lib/admin-client";
import { confirmReset, resetDemo } from "./lib/demo-reset";

async function main() {
  const supabase = createScriptAdminClient();

  if (!process.argv.includes("--yes") && !(await confirmReset("Demo reset."))) {
    console.log("Aborted. Nothing was changed.");
    process.exitCode = 1;
    return;
  }

  const removed = await resetDemo(supabase);
  for (const [bucket, n] of Object.entries(removed)) {
    console.log(`Storage: removed ${n} object(s) from ${bucket}`);
  }
  console.log("Database: reset_demo() done. Seed data kept, SO numbering restarted.");
}

main().catch((err) => {
  console.error(`FAILED: ${(err as Error).message}`);
  process.exitCode = 1;
});
