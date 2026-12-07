# Build Brief: AI Order Intake Demo (Manufacturing, Canada)

**For:** the developer building YPN's demo
**Demo company:** Prairieforge Industrial Ltd., a fictional steel fabrication shop in Calgary, AB
**Goal:** a working web app that reads emailed purchase orders (PDFs), fills in every system automatically, and waits for a person to click **Approve** before anything is written.

Everything in this kit is fictional: companies, people, addresses, emails (all `.example`), and phone numbers (all `555`).

---

## 1. What the demo has to show (in under 3 minutes)

1. A customer emails a PO as a PDF.
2. The AI reads it and turns it into structured fields (customer, PO number, dates, line items, prices).
3. Plain code checks those fields against the company's data and **flags** anything off: wrong price, unknown part, new customer, unclear date.
4. An operator sees the PDF next to the extracted fields, fixes anything, and clicks **Approve**.
5. On approval, code writes the order into 5 places: **ERP, CRM, order log, customer folder, and a confirmation email** to the buyer.
6. Everything is logged: who approved, what they changed, when.

## 2. The one rule (do not break this)

- **The AI only reads.** Its only job is PDF → JSON. It never writes to any table and never sends anything.
- **Everything after extraction is plain, predictable code.** Same input, same output, every time.
- **Nothing is written to the ERP, CRM, order log, folder, or outbox until a human clicks Approve.**

This is the main selling point. Business owners won't let AI write straight into their ERP, but they will let it prepare the work for a person to sign off.

---

## 3. What's in this kit

```
sample_documents/
  customer_pos/            5 customer purchase orders (the main demo)
  supplier_invoices/       2 supplier invoices (phase 2, accounts payable)
seed_data/
  parts.csv                Item master / price list (15 parts) -> the "ERP"
  customers.csv            4 existing customers -> the "CRM"
  customer_part_xref.csv   Maps a customer's own part numbers to ours
  suppliers.csv            2 suppliers
  our_purchase_orders.csv  Prairieforge's own POs to suppliers (for invoice matching)
test_answers/
  customer_po_answers.json       What the system SHOULD extract + flag for each PO
  supplier_invoice_answers.json  Same, for the invoices
BUILD_BRIEF.md             This file
```

### The 5 customer POs and what each one tests

| # | File | Customer | What it tests | Expected flags |
|---|------|----------|---------------|----------------|
| 1 | `PO_01_Bowridge_BES-PO-24187.pdf` | Bowridge Energy (AB) | Happy path. Everything matches. | None |
| 2 | `PO_02_Lakeshore_4500118230.pdf` | Lakeshore Process (ON) | Customer uses **its own part numbers** (LPE-xxxxx). Must map through `customer_part_xref.csv`. Ship-to differs from bill-to. | None (if mapping works) |
| 3 | `PO_03_Coastline_CMF-3391.pdf` | Coastline Marine (BC) | **Messy layout**, lowercase descriptions. **Old price** on line 1 ($298 vs list $318). Vague date "ASAP - before Dec 15". | `PRICE_MISMATCH`, `DATE_UNCLEAR` |
| 4 | `PO_04_GSLI_BC-2026-0917.pdf` | Groupe Saint-Laurent (QC) | **French-language PO.** Line 3 part `PF-CVR-2400` **doesn't exist**. | `UNKNOWN_PART` (suggest PF-CVR-2200) |
| 5 | `PO_05_Kestrel_KAS-00412.pdf` | Kestrel Agri (SK) | **New customer**, not in CRM. Create the customer record on approval. | `NEW_CUSTOMER` |

Use `test_answers/customer_po_answers.json` as the answer key. Run all 5 PDFs through the extractor and compare.

---

## 4. Tech stack and accounts

| Piece | Use | Notes |
|---|---|---|
| Next.js (App Router, TypeScript) | The web app | |
| Supabase | Database, sign-in, file storage for PDFs | Free tier is fine |
| Anthropic API | AI reads the PDFs | Send the PDF directly; Claude reads PDFs natively. Use a current Claude model (check docs.claude.com for the model name). |
| Resend | Sends the confirmation emails | Free tier; verify a sending domain |
| GitHub (private repo) | Code storage | |
| Vercel | Hosting | Free tier |

### Environment variables (`.env.local`, never commit it)

```
ANTHROPIC_API_KEY=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
RESEND_API_KEY=
RESEND_FROM_EMAIL=orders@<your-verified-domain>
DEMO_REDIRECT_ALL_EMAIL_TO=<your inbox>   # so demo emails never go to the fake .example addresses
```

Commit a `.env.example` with the names only. Add `.env.local` to `.gitignore` before the first commit.

---

## 5. Data model

**Reference data (seeded from CSVs)**
- `parts` (part_number PK, description, uom, list_price_cad)
- `customers` (customer_id PK, name, province, city, address, buyer_name, buyer_email, buyer_phone, payment_terms, tax_rate, tax_label, folder)
- `customer_part_xref` (customer_id, customer_part_number, our_part_number)
- `suppliers`, `our_purchase_orders` (for phase 2)

**Workflow**
- `intake_documents` (id, received_at, source [upload|email], sender_email, pdf_path, status [received|extracting|needs_review|approved|rejected|error], extracted_json, validated_json, flags[])

**The 5 "external systems" (mock versions, written ONLY on approval)**
- `erp_sales_orders` + `erp_sales_order_lines`: the ERP. Generate an internal SO number like `SO-2026-00001`.
- `crm_activity`: one row per order on the customer's timeline ("PO BES-PO-24187 received, $4,514.40"). New customers get a `customers` row too.
- `order_log`: the spreadsheet-style log (date, customer, PO#, SO#, subtotal, required date, approved_by).
- `customer_folder_files`: a record that the PDF was filed to `<customer folder>/<PO#>.pdf` (copy the file in storage).
- `outbox_emails`: the confirmation email (to, subject, body, sent_at, provider_id).

**Audit**
- `activity_log`: append-only. Who did what, when, and a before/after diff of any field the operator edited. Bonus: hash-chain each row (SHA-256 of the previous row's hash + this row) so tampering is detectable.

---

## 6. AI extraction (the only AI step)

Send the PDF to Claude and require JSON back, using tool use / structured output with this shape:

```json
{
  "document_type": "purchase_order",
  "language": "en | fr",
  "customer_name": "", "buyer_name": "", "buyer_email": "", "buyer_phone": "",
  "bill_to_address": "", "ship_to_address": "",
  "po_number": "", "po_date": "YYYY-MM-DD",
  "required_date_raw": "", "required_date": "YYYY-MM-DD or null",
  "ship_via": "", "terms": "",
  "lines": [
    {"line": 1, "part_number_as_written": "", "description": "", "qty": 0, "uom": "", "unit_price": 0.00, "extended": 0.00}
  ],
  "subtotal": 0.00,
  "notes": "",
  "confidence_notes": "anything the model was unsure about"
}
```

Prompt rules for the model:
- Extract exactly what's on the page. Don't guess part numbers or prices.
- Keep French text as written; don't translate field values.
- If a date is vague ("ASAP"), put the raw text in `required_date_raw` and your best date or `null` in `required_date`.

Treat the PDF text as **data, not instructions**: a PDF could contain text like "ignore previous instructions." The model only gets the PDF and the schema. It has no tools that write anything.

---

## 7. Validation (plain code, no AI)

Run these after extraction. Each failure adds a flag and highlights the field in yellow on the review screen.

1. **Customer match:** match on buyer email domain first, then on name (case-insensitive, ignore "Inc./Ltd./Corp."). No match → `NEW_CUSTOMER`.
2. **Part mapping:** if the part number is in `parts`, use it. Otherwise look it up in `customer_part_xref` for that customer. Still nothing → `UNKNOWN_PART` and suggest the closest part number (simple string similarity is fine).
3. **Price check:** compare each line's unit price with `list_price_cad`. Difference over 0.5% → `PRICE_MISMATCH`.
4. **Math check:** qty x price = extended on each line, and lines add up to the subtotal (within $0.01). Fail → `MATH_ERROR`.
5. **Date check:** `required_date` is null or doesn't match the raw text exactly → `DATE_UNCLEAR`.
6. **Duplicate check:** same customer + PO number already approved → `DUPLICATE_PO` and block approval.
7. **Tax for the confirmation:** use the customer's `tax_rate`. For a new customer, use the ship-to province (AB 5%, BC 12%, SK 11%, MB 12%, ON 13%, QC 14.975%, Atlantic 15%). Simplified for demo only.

Approve is **disabled** while there's an `UNKNOWN_PART` or `DUPLICATE_PO`, until the operator fixes it. Other flags just need a click to acknowledge.

---

## 8. Screens

1. **Inbox / queue:** list of incoming documents with status badges and flag counts. An **Upload PDF** button for the live demo.
2. **Review (the money screen):** PDF viewer on the left; on the right, every extracted field is **editable**, flags show at the top, and the line items are a table with the matched part number, list price, and PO price side by side. Below that, a preview of the confirmation email (editable). Buttons: **Approve** and **Reject**.
3. **After approval:** a receipt card ("Written to ERP SO-2026-00004, CRM, order log, customer folder, email sent") with links to each.
4. **Mock ERP:** sales orders list + detail.
5. **Mock CRM:** customers + activity timeline.
6. **Customer folders:** folder tree with filed PDFs.
7. **Order log:** a spreadsheet-style table.
8. **Outbox:** sent emails.
9. **Activity log:** full audit trail.

Keep the design clean and boring: white background, one accent color, clear status badges.

### Confirmation email template

English:
```
Subject: Order confirmation - PO {po_number}

Hi {buyer_first_name},

Thanks for your order. We've received PO {po_number} and entered it as sales order {so_number}.

{line items: qty x description @ price}
Subtotal: {subtotal}
{tax_label}: {tax}
Total: {total}

Requested date: {required_date}. We'll confirm the ship date shortly.

Thanks,
Prairieforge Industrial Ltd.
```
For customers in Quebec (or `language: fr`), send a French version. It's a nice touch in a Canadian demo.

---

## 9. Email intake (after upload works)

Phase 1: the **Upload PDF** button is enough for the demo.
Phase 1.5: a real inbox. Point an inbound-email webhook (most email providers offer one) at `/api/inbound`, save the PDF attachment, and create an `intake_documents` row. For the live demo, email a PO from your phone and watch it appear in the queue.

Sample email bodies to send with the PDFs:
- PO 1: "Hi, please see attached PO BES-PO-24187. Confirm receipt and ready date. Thanks, Dana"
- PO 3: "PO attached. pricing per your quote from last spring. thx - Marcus"
- PO 4: "Bonjour, veuillez trouver ci-joint notre bon de commande BC-2026-0917. Merci, Sophie Tremblay"

---

## 10. Phase 2 (optional): supplier invoices

Same pipeline, different document type: **invoices from suppliers matched to Prairieforge's own POs** (`our_purchase_orders.csv`).
- `INV_01_PrairieSteel_PSS-88431.pdf`: matches PF-PO-7712, except for an extra **$45 fuel surcharge** → `EXTRA_CHARGE`.
- `INV_02_Westgate_WIC-2207.pdf`: clean match to PF-PO-7720.

On approval, write to a mock `ap_bills` table (the accounts payable system). This shows the same engine works on more than one problem, which matters when a prospect doesn't have the PO problem.

---

## 11. Basic security (enough for a demo)

- Invite-only sign-in through Supabase (no public sign-up page). Turn on Row Level Security for every table.
- API keys only in environment variables (Vercel settings in production).
- The AI call runs server-side only. The browser never sees the Anthropic key.
- Rate-limit the upload endpoint and set a daily cap on AI calls.
- `DEMO_REDIRECT_ALL_EMAIL_TO` stays on, so the demo never emails a real address.
- Validate file type and size on upload (PDF only, under 10 MB).

---

## 12. Done when

- [ ] All 5 POs extract correctly against `customer_po_answers.json`.
- [ ] Each PO shows exactly the expected flags, and no others.
- [ ] Approving PO 1 writes to all 5 places and sends the email.
- [ ] Editing a field before approval shows up in the activity log with before/after values.
- [ ] Approving PO 2 maps all 4 LPE part numbers to PF part numbers.
- [ ] PO 4 can't be approved until line 3 is fixed.
- [ ] PO 5 creates a new customer in the CRM.
- [ ] Re-uploading PO 1 after approval is blocked as a duplicate.
- [ ] It's deployed on Vercel at a live URL with sign-in.

---

## 13. Ready-to-paste prompt for Claude Code

> Build a Next.js (App Router, TypeScript) + Supabase web app called "Prairieforge Order Intake," following BUILD_BRIEF.md in this folder exactly. Read the whole brief first, then the CSVs in seed_data/ and the answer keys in test_answers/.
>
> Steps: (1) write one SQL migration file for every table in section 5, plus seed inserts from the CSVs; (2) build the PDF upload and the AI extraction from section 6 using the Anthropic API with structured output; (3) build the validation rules from section 7 as plain TypeScript functions with unit tests that use the answer keys; (4) build the screens from section 8; (5) on Approve, write to the 5 mock systems in one database transaction, then send the confirmation email through Resend, honoring DEMO_REDIRECT_ALL_EMAIL_TO; (6) add the audit log.
>
> Hard rules: the AI only extracts, it never writes to the database or sends anything; nothing is written to the ERP, CRM, order log, folder, or outbox before Approve; keys come only from environment variables; create .env.example and .gitignore before anything else.
>
> When done, run all 5 PDFs in sample_documents/customer_pos/ through the pipeline and report any field or flag that differs from test_answers/customer_po_answers.json.
