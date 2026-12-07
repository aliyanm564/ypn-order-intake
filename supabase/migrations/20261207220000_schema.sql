-- Phase 1: core schema.
-- Reference data, intake workflow, the 5 mock systems, audit log and AI call log.
-- Conventions: money numeric(12,2), tax rates numeric(7,5), timestamptz defaulting
-- to now() (stored as UTC), text + check constraints instead of enums.
-- Security (RLS, grants, audit triggers) is in the next migration.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- SO numbers: SO-<year>-<5-digit sequence>
-- ---------------------------------------------------------------------------

create sequence public.so_number_seq as bigint start with 1 increment by 1 no cycle;

-- Year is taken in UTC. Numbers past 99999 keep all their digits.
create function public.next_so_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n bigint := nextval('public.so_number_seq');
begin
  return 'SO-' || to_char(now() at time zone 'UTC', 'YYYY') || '-'
    || case when n < 100000 then lpad(n::text, 5, '0') else n::text end;
end;
$$;

comment on function public.next_so_number() is
  'Returns the next sales order number, SO-<UTC year>-<5-digit padded sequence>.';

-- ---------------------------------------------------------------------------
-- Reference data (seeded from docs/kit/seed_data/*.csv)
-- ---------------------------------------------------------------------------

create table public.parts (
  part_number    text primary key,
  description    text not null,
  uom            text not null,
  list_price_cad numeric(12,2) not null check (list_price_cad >= 0),
  created_at     timestamptz not null default now()
);

create table public.customers (
  customer_id   text primary key check (customer_id ~ '^C-[0-9]{4,}$'),
  name          text not null check (btrim(name) <> ''),
  province      text check (province ~ '^[A-Z]{2}$'),
  city          text,
  address       text,
  buyer_name    text,
  buyer_email   text,
  buyer_phone   text,
  payment_terms text,
  tax_rate      numeric(7,5) not null check (tax_rate >= 0 and tax_rate < 1),
  tax_label     text not null,
  folder        text not null check (folder like '/Customers/%'),
  source        text not null default 'seed' check (source in ('seed', 'intake')),
  created_at    timestamptz not null default now()
);

create index customers_buyer_email_lower_idx on public.customers (lower(buyer_email));

create table public.customer_part_xref (
  customer_id          text not null references public.customers (customer_id) on delete cascade,
  customer_part_number text not null,
  our_part_number      text not null references public.parts (part_number),
  primary key (customer_id, customer_part_number)
);

create index customer_part_xref_our_part_idx on public.customer_part_xref (our_part_number);

create table public.suppliers (
  supplier_id text primary key check (supplier_id ~ '^S-[0-9]{4,}$'),
  name        text not null,
  address     text,
  email       text,
  terms       text,
  created_at  timestamptz not null default now()
);

-- Our own POs to suppliers (for the phase-2 invoice matching). Normalized from
-- the flat our_purchase_orders.csv into header + lines.
create table public.our_purchase_orders (
  po_number   text primary key,
  supplier_id text not null references public.suppliers (supplier_id),
  created_at  timestamptz not null default now()
);

create index our_purchase_orders_supplier_idx on public.our_purchase_orders (supplier_id);

create table public.our_purchase_order_lines (
  po_number      text not null references public.our_purchase_orders (po_number) on delete cascade,
  line           integer not null check (line > 0),
  description    text not null,
  qty            numeric(12,3) not null check (qty > 0),
  uom            text not null,
  unit_price_cad numeric(12,2) not null check (unit_price_cad >= 0),
  primary key (po_number, line)
);

-- ---------------------------------------------------------------------------
-- Workflow
-- ---------------------------------------------------------------------------

create table public.intake_documents (
  id                 uuid primary key default gen_random_uuid(),
  received_at        timestamptz not null default now(),
  source             text not null check (source in ('upload', 'email')),
  sender_email       text,
  original_filename  text,
  pdf_path           text,
  file_sha256        text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  status             text not null default 'received'
                     check (status in ('received', 'extracting', 'needs_review', 'approved', 'rejected', 'error')),
  extracted_json     jsonb,
  validated_json     jsonb,
  flags              jsonb not null default '[]'::jsonb check (jsonb_typeof(flags) = 'array'),
  acknowledged_flags jsonb not null default '[]'::jsonb check (jsonb_typeof(acknowledged_flags) = 'array'),
  customer_id        text references public.customers (customer_id) on delete set null,
  po_number          text,
  error_message      text,
  approved_by        uuid references auth.users (id) on delete set null,
  approved_at        timestamptz,
  rejected_by        uuid references auth.users (id) on delete set null,
  rejected_at        timestamptz,
  reject_reason      text,
  constraint intake_documents_approved_has_time check (status <> 'approved' or approved_at is not null),
  constraint intake_documents_rejected_has_time check (status <> 'rejected' or rejected_at is not null)
);

create index intake_documents_file_sha256_idx on public.intake_documents (file_sha256);
-- Duplicate-PO check: same customer + PO number.
create index intake_documents_customer_po_idx on public.intake_documents (customer_id, po_number);
create index intake_documents_po_number_idx on public.intake_documents (po_number);
create index intake_documents_status_received_idx on public.intake_documents (status, received_at desc);

-- ---------------------------------------------------------------------------
-- Mock systems (written only by Approve)
-- ---------------------------------------------------------------------------

create table public.erp_sales_orders (
  id                 uuid primary key default gen_random_uuid(),
  so_number          text not null unique default public.next_so_number(),
  intake_document_id uuid not null unique references public.intake_documents (id),
  customer_id        text not null references public.customers (customer_id),
  customer_po_number text not null,
  po_date            date,
  buyer_name         text,
  buyer_email        text,
  payment_terms      text,
  bill_to            text,
  ship_to            text,
  ship_to_raw        text,
  required_date      date,
  required_date_raw  text,
  subtotal           numeric(12,2) not null check (subtotal >= 0),
  tax_label          text not null,
  tax_rate           numeric(7,5) not null check (tax_rate >= 0 and tax_rate < 1),
  tax                numeric(12,2) not null check (tax >= 0),
  total              numeric(12,2) not null check (total >= 0),
  currency           text not null default 'CAD' check (currency ~ '^[A-Z]{3}$'),
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  -- Approve must be idempotent: one ERP order per customer PO.
  constraint erp_sales_orders_customer_po_key unique (customer_id, customer_po_number),
  constraint erp_sales_orders_total_is_sum check (total = subtotal + tax)
);

create table public.erp_sales_order_lines (
  sales_order_id       uuid not null references public.erp_sales_orders (id) on delete cascade,
  line_number          integer not null check (line_number > 0),
  customer_part_number text,
  our_part_number      text not null references public.parts (part_number),
  description          text,
  qty                  numeric(12,3) not null check (qty > 0),
  uom                  text,
  unit_price           numeric(12,2) not null check (unit_price >= 0),
  list_price           numeric(12,2) check (list_price >= 0),
  extended             numeric(12,2) not null,
  primary key (sales_order_id, line_number)
);

create index erp_sales_order_lines_part_idx on public.erp_sales_order_lines (our_part_number);

create table public.crm_activity (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        text not null references public.customers (customer_id),
  intake_document_id uuid references public.intake_documents (id),
  sales_order_id     uuid references public.erp_sales_orders (id),
  activity_type      text not null default 'po_received'
                     check (activity_type in ('po_received', 'customer_created', 'confirmation_sent', 'note')),
  summary            text not null,
  amount             numeric(12,2),
  occurred_at        timestamptz not null default now(),
  created_by         uuid references auth.users (id) on delete set null
);

create index crm_activity_customer_time_idx on public.crm_activity (customer_id, occurred_at desc);
create index crm_activity_intake_idx on public.crm_activity (intake_document_id);
create index crm_activity_sales_order_idx on public.crm_activity (sales_order_id);

-- Spreadsheet-style order log. Names/emails are snapshots, as a spreadsheet would hold.
create table public.order_log (
  id                 uuid primary key default gen_random_uuid(),
  logged_at          timestamptz not null default now(),
  order_date         date not null default (now() at time zone 'UTC')::date,
  intake_document_id uuid not null unique references public.intake_documents (id),
  customer_id        text not null references public.customers (customer_id),
  customer_name      text not null,
  customer_po_number text not null,
  so_number          text not null unique references public.erp_sales_orders (so_number),
  subtotal           numeric(12,2) not null,
  required_date      date,
  required_date_raw  text,
  approved_by        uuid references auth.users (id) on delete set null,
  approved_by_email  text
);

create index order_log_customer_idx on public.order_log (customer_id);

create table public.customer_folder_files (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        text not null references public.customers (customer_id),
  intake_document_id uuid not null references public.intake_documents (id),
  sales_order_id     uuid references public.erp_sales_orders (id),
  folder             text not null,      -- display path, e.g. /Customers/Bowridge Energy Services
  file_name          text not null,      -- <PO#>.pdf
  storage_bucket     text not null default 'customer-folders',
  storage_path       text not null,      -- slugified object key
  created_at         timestamptz not null default now(),
  copied_at          timestamptz,        -- set once the PDF copy in Storage succeeds
  constraint customer_folder_files_object_key unique (storage_bucket, storage_path)
);

create index customer_folder_files_customer_idx on public.customer_folder_files (customer_id);
create index customer_folder_files_intake_idx on public.customer_folder_files (intake_document_id);
create index customer_folder_files_sales_order_idx on public.customer_folder_files (sales_order_id);

create table public.outbox_emails (
  id                 uuid primary key default gen_random_uuid(),
  intake_document_id uuid references public.intake_documents (id),
  sales_order_id     uuid references public.erp_sales_orders (id),
  original_to        text not null,     -- who the email was meant for (kept visible)
  actual_to          text not null,     -- DEMO_REDIRECT_ALL_EMAIL_TO
  from_address       text,
  subject            text not null,
  body               text not null,
  language           text not null default 'en' check (language in ('en', 'fr')),
  status             text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  provider_id        text,
  error              text,
  attempts           integer not null default 0 check (attempts >= 0),
  created_at         timestamptz not null default now(),
  sent_at            timestamptz,
  constraint outbox_emails_sent_has_time check (status <> 'sent' or sent_at is not null)
);

create index outbox_emails_intake_idx on public.outbox_emails (intake_document_id);
create index outbox_emails_sales_order_idx on public.outbox_emails (sales_order_id);
create index outbox_emails_status_idx on public.outbox_emails (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Audit + AI usage
-- ---------------------------------------------------------------------------

-- Append-only, hash-chained (triggers in the security migration).
-- actor_id has no FK to auth.users on purpose: deleting a user must never
-- require rewriting audit rows.
create table public.activity_log (
  id                 bigserial primary key,
  at                 timestamptz not null default now(),
  actor_id           uuid,
  actor_email        text,
  action             text not null,
  intake_document_id uuid references public.intake_documents (id),
  details            jsonb not null default '{}'::jsonb,  -- e.g. before/after diffs
  prev_hash          text,
  hash               text not null
);

create index activity_log_intake_idx on public.activity_log (intake_document_id);
create index activity_log_at_idx on public.activity_log (at desc);

-- One row per Anthropic call. Used for the daily cap and cost-per-PO.
create table public.ai_calls (
  id                 uuid primary key default gen_random_uuid(),
  at                 timestamptz not null default now(),
  intake_document_id uuid references public.intake_documents (id),
  model              text not null,
  input_tokens       integer check (input_tokens >= 0),
  output_tokens      integer check (output_tokens >= 0),
  duration_ms        integer check (duration_ms >= 0),
  success            boolean not null,
  error              text
);

create index ai_calls_at_idx on public.ai_calls (at desc);
create index ai_calls_intake_idx on public.ai_calls (intake_document_id);
