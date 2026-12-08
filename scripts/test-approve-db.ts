/**
 * End-to-end Approve test against the LIVE database (npm run test:approve-db).
 *
 * Runs the same server code the Approve button uses (approveDocument /
 * approve_order), with emails redirected to Resend's test inbox
 * delivered@resend.dev (or not sent at all with --no-send):
 *
 *   1. PO 1 fixture -> approve -> a matching row in every system
 *   2. approve PO 1 again -> same SO number, no new rows
 *   3. a second PO 1 document -> blocked as a duplicate (validation), and the
 *      database itself refuses it with DUPLICATE_PO (approve_order called directly)
 *   4. PO 5 fixture -> approve -> new customer C-1005
 *   5. the audit log hash chain is intact
 *
 * It resets the demo before and after (wipes uploads, orders, emails and the
 * audit log; seed data is kept), so it asks first unless run with --yes.
 *
 *   npm run test:approve-db            # asks for confirmation
 *   npm run test:approve-db -- --yes   # no prompt
 *   npm run test:approve-db -- --yes --no-send
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { approveDocument } from "../src/lib/approve/server";
import { buildApprovalPayload } from "../src/lib/approve/payload";
import type { Json } from "../src/lib/database.types";
import type { PurchaseOrderExtraction } from "../src/lib/extraction/schema";
import { ackKey, validateOrder } from "../src/lib/validation";
import { loadRefData } from "../src/lib/validation/load-ref-data";
import { createScriptAdminClient, loadEnvLocal } from "./lib/admin-client";
import { confirmReset, resetDemo } from "./lib/demo-reset";

loadEnvLocal();

const args = new Set(process.argv.slice(2));
const SEND = !args.has("--no-send");
const TEST_REDIRECT = "delivered@resend.dev";
const ACTOR = { id: null, email: "test-approve-db@script.local" };
const OPTIONS = { env: { DEMO_REDIRECT_ALL_EMAIL_TO: TEST_REDIRECT }, sendEmail: SEND };

const db = createScriptAdminClient();
const failures: string[] = [];
let passes = 0;

function check(condition: unknown, what: string, detail?: unknown) {
  if (condition) {
    passes++;
    console.log(`  ✓ ${what}`);
  } else {
    failures.push(what);
    console.log(`  ✗ ${what}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
  }
}

const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/extractions/${name}.json`, "utf8")) as { data: PurchaseOrderExtraction }).data;

/** Inserts a needs_review document like the process route would, with its PDF in the intake bucket. */
async function insertDocument(fixtureName: string, pdfName: string, acknowledge: boolean): Promise<string> {
  const id = randomUUID();
  const extracted = fixture(fixtureName);
  const pdf = readFileSync(`docs/kit/sample_documents/customer_pos/${pdfName}`);
  const up = await db.storage.from("intake").upload(`${id}.pdf`, pdf, { contentType: "application/pdf" });
  if (up.error) throw new Error(`upload: ${up.error.message}`);

  const validated = validateOrder({ extracted, current: extracted, refData: await loadRefData({ excludeDocumentId: id }), documentId: id });
  const { error } = await db.from("intake_documents").insert({
    id,
    source: "upload",
    status: "needs_review",
    original_filename: pdfName,
    pdf_path: `${id}.pdf`,
    extracted_json: extracted as unknown as Json,
    validated_json: validated as unknown as Json,
    flags: validated.flags as unknown as NonNullable<Json>,
    acknowledged_flags: acknowledge ? validated.flags.filter((f) => f.severity === "ack").map(ackKey) : [],
    customer_id: validated.customer.kind === "matched" ? validated.customer.customer_id : null,
    po_number: extracted.po_number,
  });
  if (error) throw new Error(`insert: ${error.message}`);
  return id;
}

const TABLES = ["erp_sales_orders", "crm_activity", "order_log", "customer_folder_files", "outbox_emails", "customers"] as const;

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of [...TABLES, "erp_sales_order_lines", "activity_log"] as const) {
    const { count, error } = await db.from(t).select("*", { count: "exact", head: true });
    if (error) throw new Error(`count ${t}: ${error.message}`);
    out[t] = count ?? 0;
  }
  return out;
}

async function main() {
  console.log(`Approve end-to-end test (live database). Email: ${SEND ? `sent to ${TEST_REDIRECT}` : "not sent (--no-send)"}`);
  if (!args.has("--yes") && !(await confirmReset("This test resets the demo before and after it runs."))) {
    console.log("Cancelled.");
    process.exit(1);
  }
  await resetDemo(db);

  // ---- 1. PO 1 -----------------------------------------------------------------
  console.log("\n1. Approve PO 1");
  const doc1 = await insertDocument("PO_01_Bowridge_BES-PO-24187", "PO_01_Bowridge_BES-PO-24187.pdf", true);
  const r1 = await approveDocument(doc1, ACTOR, OPTIONS);
  check(r1.kind === "approved", "approved", r1);
  if (r1.kind !== "approved") throw new Error("PO 1 was not approved; stopping.");
  const so1 = r1.receipt.soNumber;
  check(/^SO-\d{4}-\d{5}$/.test(so1), `SO number ${so1}`);

  const { data: erp } = await db.from("erp_sales_orders").select("*").eq("intake_document_id", doc1).single();
  check(erp?.customer_id === "C-1001" && erp?.customer_po_number === "BES-PO-24187", "ERP order: C-1001, PO BES-PO-24187", erp);
  check(Number(erp?.subtotal) === 4514.4 && Number(erp?.tax) === 225.72 && Number(erp?.total) === 4740.12, "ERP totals 4514.40 + 225.72 = 4740.12");
  check(erp?.ship_to === "Bowridge Yard 3, 9205 48 Street SE, Calgary, AB T2C 2R1", "ERP ship-to");
  const { data: lines } = await db.from("erp_sales_order_lines").select("*").eq("sales_order_id", erp!.id).order("line_number");
  check(lines?.length === 3 && lines[0].our_part_number === "PF-BRK-2040" && Number(lines[0].extended) === 2220, "ERP lines (3)", lines);

  const { data: crm } = await db.from("crm_activity").select("activity_type, summary, amount").eq("intake_document_id", doc1);
  const poReceived = crm?.find((c) => c.activity_type === "po_received");
  check(poReceived?.summary === "PO BES-PO-24187 received, $4,514.40" && Number(poReceived?.amount) === 4514.4, "CRM po_received", poReceived);
  check(!crm?.some((c) => c.activity_type === "customer_created"), "no customer_created for an existing customer");

  const { data: log } = await db.from("order_log").select("*").eq("intake_document_id", doc1).single();
  check(log?.so_number === so1 && log?.customer_name === "Bowridge Energy Services Inc." && log?.approved_by_email === ACTOR.email, "order log row", log);

  const { data: folder } = await db.from("customer_folder_files").select("*").eq("intake_document_id", doc1).single();
  check(folder?.storage_path === "customers/bowridge-energy-services/bes-po-24187.pdf", "folder record path", folder?.storage_path);
  check(folder?.copied_at !== null, "folder copied_at set");
  const copied = await db.storage.from("customer-folders").download(folder!.storage_path);
  check(!copied.error && (copied.data?.size ?? 0) > 1000, "PDF copied into customer-folders", copied.error?.message);

  const { data: outbox } = await db.from("outbox_emails").select("*").eq("intake_document_id", doc1).single();
  check(outbox?.original_to === "dana.kowalski@bowridge.example" && outbox?.actual_to === TEST_REDIRECT, "outbox recipients (original kept, sent to redirect)", outbox);
  check(outbox?.body.includes(`sales order ${so1}.`) && !outbox?.body.includes("[Demo"), "outbox body has the SO number and no demo banner");
  if (SEND) {
    check(outbox?.status === "sent" && outbox?.provider_id && outbox?.attempts === 1, "email sent via Resend (1 attempt)", { status: outbox?.status, error: outbox?.error });
    const { data: sentCrm } = await db.from("crm_activity").select("id").eq("intake_document_id", doc1).eq("activity_type", "confirmation_sent");
    check(sentCrm?.length === 1, "CRM confirmation_sent");
  } else {
    check(outbox?.status === "pending" && outbox?.attempts === 0, "email left pending (--no-send)");
  }

  const { data: audit } = await db.from("activity_log").select("action, details").eq("intake_document_id", doc1).order("id");
  const approvedEntry = audit?.find((a) => a.action === "order_approved");
  check((approvedEntry?.details as { so_number?: string })?.so_number === so1, "audit order_approved with SO number");
  check(audit?.some((a) => a.action === "pdf_filed"), "audit pdf_filed");

  const { data: intake } = await db.from("intake_documents").select("status, approved_at, customer_id").eq("id", doc1).single();
  check(intake?.status === "approved" && intake.approved_at && intake.customer_id === "C-1001", "intake approved");

  // ---- 2. Idempotent -------------------------------------------------------------
  console.log("\n2. Approve PO 1 again");
  const before = await counts();
  const r2 = await approveDocument(doc1, ACTOR, OPTIONS);
  check(r2.kind === "approved" && r2.receipt.soNumber === so1 && r2.alreadyApproved, "same SO number, already approved", r2.kind);
  const after = await counts();
  check(JSON.stringify(before) === JSON.stringify(after), "no new rows anywhere", { before, after });
  // The database function on its own is idempotent too.
  const { data: again, error: againError } = await db.rpc("approve_order", { payload: { intake_document_id: doc1, so_number: "SO-0000-99999" } });
  check(!againError && (again as { so_number?: string })?.so_number === so1, "approve_order returns the stored result", againError?.message);

  // ---- 3. Duplicate ----------------------------------------------------------------
  console.log("\n3. A second PO 1 document");
  const doc2 = await insertDocument("PO_01_Bowridge_BES-PO-24187", "PO_01_Bowridge_BES-PO-24187.pdf", true);
  const r3 = await approveDocument(doc2, ACTOR, OPTIONS);
  check(r3.kind === "blocked" && r3.blockers.includes("Duplicate PO BES-PO-24187: reject this document"), "blocked by DUPLICATE_PO", r3);

  // Bypass validation: the database constraint must still refuse it, and roll everything back.
  const po1 = fixture("PO_01_Bowridge_BES-PO-24187");
  const noDupRef = { ...(await loadRefData({ excludeDocumentId: doc2 })), existingOrders: [] };
  const v2 = validateOrder({ extracted: po1, current: po1, refData: noDupRef, documentId: doc2 });
  const payload2 = buildApprovalPayload(v2, null, ACTOR, { id: doc2, extracted: po1, acknowledgedKeys: [] }, "SO-0000-00002", { DEMO_REDIRECT_ALL_EMAIL_TO: TEST_REDIRECT });
  const beforeDup = await counts();
  const dup = await db.rpc("approve_order", { payload: payload2 as unknown as Json });
  check(dup.error?.message.startsWith("DUPLICATE_PO:"), "approve_order raises DUPLICATE_PO", dup.error?.message);
  check(JSON.stringify(beforeDup) === JSON.stringify(await counts()), "nothing written (rolled back)");
  const { data: doc2Row } = await db.from("intake_documents").select("status").eq("id", doc2).single();
  check(doc2Row?.status === "needs_review", "second document still needs review");

  // ---- 4. New customer ----------------------------------------------------------------
  console.log("\n4. Approve PO 5 (new customer)");
  const doc5 = await insertDocument("PO_05_Kestrel_KAS-00412", "PO_05_Kestrel_KAS-00412.pdf", true);
  const r5 = await approveDocument(doc5, ACTOR, OPTIONS);
  check(r5.kind === "approved" && r5.receipt.customer.id === "C-1005" && r5.receipt.customer.isNew, "approved as new customer C-1005", r5);
  const { data: kestrel } = await db.from("customers").select("*").eq("customer_id", "C-1005").single();
  check(
    kestrel?.name === "Kestrel Agri Solutions Corp." && kestrel.source === "intake" && kestrel.province === "SK" && Number(kestrel.tax_rate) === 0.11 && kestrel.folder === "/Customers/Kestrel Agri Solutions",
    "customer C-1005 record",
    kestrel,
  );
  const { data: crm5 } = await db.from("crm_activity").select("activity_type").eq("intake_document_id", doc5);
  check(crm5?.some((c) => c.activity_type === "customer_created"), "CRM customer_created");
  const { data: erp5 } = await db.from("erp_sales_orders").select("customer_id, tax_label, tax").eq("intake_document_id", doc5).single();
  check(erp5?.customer_id === "C-1005" && erp5.tax_label === "GST 5% + PST 6%" && Number(erp5.tax) === 442.09, "ERP order for C-1005 with SK tax", erp5);
  const { data: intake5 } = await db.from("intake_documents").select("customer_id").eq("id", doc5).single();
  check(intake5?.customer_id === "C-1005", "intake linked to C-1005");

  // ---- 5. Audit chain ------------------------------------------------------------------
  console.log("\n5. Audit log");
  const { data: chain } = await db.rpc("verify_activity_log_chain");
  check((chain as { valid?: boolean })?.valid === true, "hash chain intact", chain);
}

main()
  .catch((err) => {
    failures.push(`crashed: ${(err as Error).message}`);
    console.error(err);
  })
  .finally(async () => {
    try {
      await resetDemo(db);
      console.log("\nDemo reset done.");
    } catch (err) {
      console.error(`Demo reset failed: ${(err as Error).message}`);
      failures.push("reset");
    }
    console.log(`\n${passes} passed, ${failures.length} failed`);
    process.exit(failures.length ? 1 : 0);
  });
