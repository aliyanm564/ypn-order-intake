# Start Here, Aliyan

## What we're building

A website that saves a company from typing orders by hand.

Right now, when a customer emails a company an order (a "purchase order," or PO), someone at the company reads the PDF and types the same info into 5 different places. It takes forever.

Our app does it for them:

1. **An order PDF comes in.**
2. **AI reads it** and pulls out the important info (who's ordering, what, how many, what price).
3. **The app checks it** against the company's price list and customer list, and highlights anything that looks wrong.
4. **A person looks it over**, fixes anything, and clicks **Approve**.
5. **The app fills in all 5 places** and emails the customer a confirmation.

That's it. That's the demo.

## The one rule

**The AI only reads. It never saves or sends anything.**

Everything after reading is normal code. Nothing gets saved anywhere until a person clicks Approve. This is the whole reason businesses will trust it, so don't skip it.

---

## What's in the folder

- **`sample_documents/customer_pos/`**: 5 fake order PDFs to test with. *(Start here.)*
- **`seed_data/`**: the fake company's price list, customer list, etc. Load these into the database.
- **`test_answers/`**: what the app *should* get from each PDF. Use it to check your work.
- **`sample_documents/supplier_invoices/`**: 2 fake bills. Only for later (step 7).
- **`BUILD_BRIEF_DETAILED.md`**: the full technical version of this doc, if you want more detail.

The fake company is **Prairieforge Industrial Ltd.**, a steel shop in Calgary. Everything is made up.

---

## The 5 test orders (each one tests something)

| Order | What's special about it | What the app should do |
|---|---|---|
| **1. Bowridge** | Nothing. Everything's correct. | Just work. |
| **2. Lakeshore** | Customer uses their own part numbers, not ours. | Translate them using `customer_part_xref.csv`. |
| **3. Coastline** | Messy layout. One price is wrong ($298, should be $318). Date says "ASAP." | Flag the price and the date. |
| **4. Groupe Saint-Laurent** | It's in **French**. One part number doesn't exist. | Read the French fine. Flag the bad part and block Approve until it's fixed. |
| **5. Kestrel** | Brand-new customer. | Flag "new customer" and add them on Approve. |

If all 5 work, the demo is done.

---

## The 5 places the order gets "typed into"

These are just database tables pretending to be the company's real systems:

1. **ERP**: the main order system (`erp_sales_orders`)
2. **CRM**: the customer contact list (`crm_activity`)
3. **Order log**: like a spreadsheet of all orders (`order_log`)
4. **Customer folder**: save a copy of the PDF in the customer's folder
5. **Email**: send the customer a "we got your order" email

Plus an **activity log** that records who approved what, and what they changed.

---

## Tools you'll need

| Tool | What it's for | Cost |
|---|---|---|
| **Claude Code** | Writes the code with you | Your plan |
| **Next.js** | The website | Free |
| **Supabase** | The database, logins and file storage | Free |
| **Anthropic API key** | Lets the app ask Claude to read PDFs | A few cents per PDF |
| **Resend** | Sends the confirmation emails | Free |
| **GitHub** | Saves the code (set it to **private**) | Free |
| **Vercel** | Puts it on the internet | Free |

**Keys go in a file called `.env.local`. Never upload that file to GitHub.**

---

## Build it in this order

1. **Set up the project.** Create the database tables and load the CSV files from `seed_data/`.
2. **Upload button.** Let someone upload a PDF.
3. **AI reads the PDF.** Send it to Claude, get the info back as JSON.
4. **Checks.** Plain code that compares the info to the price list and customer list, and flags problems.
5. **Review screen.** PDF on the left, editable fields on the right, problems highlighted in yellow, an Approve button. *(This is the screen clients care about most. Make it look clean.)*
6. **Approve.** Write to the 5 places and send the email.
7. **Extras (only after 1 to 6 work):**
   - A **"time saved" counter** ("this took 40 seconds; by hand it takes about 8 minutes")
   - A **QuickBooks Online** connection (lots of small Canadian companies use it)
   - The **supplier bills** in `supplier_invoices/`
   - Receiving orders by **email** instead of upload
8. **Put it online** on Vercel, with a login so only we can use it.

**Important:** while testing, send every email to your own inbox, not the fake customer emails.

---

## You're done when

- [ ] All 5 orders read correctly (check against `test_answers/`)
- [ ] The right problems get flagged on orders 3, 4 and 5
- [ ] Clicking Approve fills all 5 places and sends the email
- [ ] Order 4 can't be approved until the bad part is fixed
- [ ] Uploading the same order twice gets blocked
- [ ] It's live at a link with a login

---

## Copy and paste this into Claude Code to start

> Build a Next.js + Supabase web app called "Prairieforge Order Intake." Read START_HERE_Aliyan.md first, then BUILD_BRIEF_DETAILED.md for the details, then the CSVs in seed_data/ and the answer keys in test_answers/.
>
> Build it in the order listed in "Build it in this order," steps 1 to 6 first. Rules: the AI only reads PDFs and never saves or sends anything; nothing is saved to the ERP, CRM, order log, folder or email until someone clicks Approve; API keys only go in .env.local, which must be in .gitignore; while testing, send all emails to my own address.
>
> When you're done, run all 5 PDFs in sample_documents/customer_pos/ and tell me anything that doesn't match test_answers/customer_po_answers.json.
