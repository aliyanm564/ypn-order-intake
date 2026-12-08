-- Phase 6: approve_order(payload) writes an approved order into every mock
-- system in ONE transaction (a plpgsql function body runs atomically: any
-- error rolls everything back).
--
-- Called only by server code with the secret key (service_role), after the
-- server has re-validated the order. The payload is built by
-- src/lib/approve/payload.ts (buildApprovalPayload); its shape:
--
-- {
--   intake_document_id, so_number,
--   actor:    { id (uuid|null), email },
--   customer: { kind: "existing", customer_id }
--           | { kind: "new", record: { name, province, city, address, buyer_name,
--               buyer_email, buyer_phone, payment_terms, tax_rate, tax_label, folder } },
--   order:    { customer_name, customer_po_number, po_date, buyer_name, buyer_email,
--               payment_terms, bill_to, ship_to, ship_to_raw, required_date,
--               required_date_raw, subtotal, tax_label, tax_rate, tax, total, currency },
--   lines:    [ { line_number, customer_part_number, our_part_number, description,
--                 qty, uom, unit_price, list_price, extended } ],
--   crm:      { po_received_summary, customer_created_summary },
--   folder:   { folder, file_name, storage_path },
--   email:    { original_to, actual_to, from_address, subject, body, language },
--   snapshot: { ... final validated order, acknowledged flags, name as printed ... },
--   flags
-- }
--
-- Returns { so_number, customer_id, new_customer, erp_order_id, folder_file_id,
-- outbox_email_id, already_approved }.
--
-- Idempotent: if the document is already approved, the stored result is
-- returned and nothing is written. A second document with the same customer +
-- PO number fails on erp_sales_orders_customer_po_key with "DUPLICATE_PO: ...".

create function public.approve_order(payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_doc_id      uuid := (payload ->> 'intake_document_id')::uuid;
  v_doc         public.intake_documents%rowtype;
  v_actor_id    uuid := nullif(payload #>> '{actor,id}', '')::uuid;
  v_actor_email text := payload #>> '{actor,email}';
  v_customer    jsonb := payload -> 'customer';
  v_order       jsonb := payload -> 'order';
  v_customer_id text;
  v_new         boolean := false;
  v_so_number   text := payload ->> 'so_number';
  v_erp_id      uuid;
  v_folder_id   uuid;
  v_outbox_id   uuid;
  v_constraint  text;
  v_next        integer;
begin
  if v_doc_id is null or v_so_number is null or v_so_number = '' then
    raise exception 'INVALID_PAYLOAD: intake_document_id and so_number are required';
  end if;

  -- 1. Lock the document: concurrent approvals of the same document queue here.
  select * into v_doc from public.intake_documents where id = v_doc_id for update;
  if not found then
    raise exception 'NOT_FOUND: intake document % does not exist', v_doc_id;
  end if;

  -- 2. Already approved: return what was written the first time (idempotent).
  if v_doc.status = 'approved' then
    select e.id, e.so_number, e.customer_id into v_erp_id, v_so_number, v_customer_id
    from public.erp_sales_orders e where e.intake_document_id = v_doc_id;
    select f.id into v_folder_id from public.customer_folder_files f
    where f.intake_document_id = v_doc_id order by f.created_at limit 1;
    select o.id into v_outbox_id from public.outbox_emails o
    where o.intake_document_id = v_doc_id order by o.created_at limit 1;
    v_new := exists (
      select 1 from public.crm_activity c
      where c.intake_document_id = v_doc_id and c.activity_type = 'customer_created'
    );
    return jsonb_build_object(
      'so_number', v_so_number, 'customer_id', v_customer_id, 'new_customer', v_new,
      'erp_order_id', v_erp_id, 'folder_file_id', v_folder_id, 'outbox_email_id', v_outbox_id,
      'already_approved', true
    );
  end if;

  if v_doc.status <> 'needs_review' then
    raise exception 'NOT_REVIEWABLE: document is %, only documents waiting for review can be approved', v_doc.status;
  end if;

  -- 3. Customer: existing, or create the next C-#### (serialized by an advisory lock).
  if v_customer ->> 'kind' = 'existing' then
    v_customer_id := v_customer ->> 'customer_id';
    if not exists (select 1 from public.customers where customer_id = v_customer_id) then
      raise exception 'UNKNOWN_CUSTOMER: % does not exist', v_customer_id;
    end if;
  elsif v_customer ->> 'kind' = 'new' then
    perform pg_advisory_xact_lock(hashtext('public.customers.next_id'));
    select coalesce(max(substring(customer_id from 3)::integer), 1000) + 1 into v_next
    from public.customers;
    v_customer_id := 'C-' || lpad(v_next::text, 4, '0');
    insert into public.customers (
      customer_id, name, province, city, address, buyer_name, buyer_email, buyer_phone,
      payment_terms, tax_rate, tax_label, folder, source
    ) values (
      v_customer_id,
      v_customer #>> '{record,name}',
      v_customer #>> '{record,province}',
      v_customer #>> '{record,city}',
      v_customer #>> '{record,address}',
      v_customer #>> '{record,buyer_name}',
      v_customer #>> '{record,buyer_email}',
      v_customer #>> '{record,buyer_phone}',
      v_customer #>> '{record,payment_terms}',
      (v_customer #>> '{record,tax_rate}')::numeric,
      v_customer #>> '{record,tax_label}',
      v_customer #>> '{record,folder}',
      'intake'
    );
    v_new := true;
  else
    raise exception 'INVALID_PAYLOAD: customer.kind must be existing or new';
  end if;

  -- 4. ERP order + lines. One order per customer + PO number.
  begin
    insert into public.erp_sales_orders (
      so_number, intake_document_id, customer_id, customer_po_number, po_date,
      buyer_name, buyer_email, payment_terms, bill_to, ship_to, ship_to_raw,
      required_date, required_date_raw, subtotal, tax_label, tax_rate, tax, total,
      currency, created_by
    ) values (
      v_so_number, v_doc_id, v_customer_id,
      v_order ->> 'customer_po_number',
      (v_order ->> 'po_date')::date,
      v_order ->> 'buyer_name',
      v_order ->> 'buyer_email',
      v_order ->> 'payment_terms',
      v_order ->> 'bill_to',
      v_order ->> 'ship_to',
      v_order ->> 'ship_to_raw',
      (v_order ->> 'required_date')::date,
      v_order ->> 'required_date_raw',
      (v_order ->> 'subtotal')::numeric,
      v_order ->> 'tax_label',
      (v_order ->> 'tax_rate')::numeric,
      (v_order ->> 'tax')::numeric,
      (v_order ->> 'total')::numeric,
      coalesce(v_order ->> 'currency', 'CAD'),
      v_actor_id
    )
    returning id into v_erp_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'erp_sales_orders_customer_po_key' then
      raise exception 'DUPLICATE_PO: PO % from customer % is already in the ERP',
        v_order ->> 'customer_po_number', v_customer_id;
    end if;
    raise;
  end;

  insert into public.erp_sales_order_lines (
    sales_order_id, line_number, customer_part_number, our_part_number, description,
    qty, uom, unit_price, list_price, extended
  )
  select
    v_erp_id,
    (l ->> 'line_number')::integer,
    l ->> 'customer_part_number',
    l ->> 'our_part_number',
    l ->> 'description',
    (l ->> 'qty')::numeric,
    l ->> 'uom',
    (l ->> 'unit_price')::numeric,
    (l ->> 'list_price')::numeric,
    (l ->> 'extended')::numeric
  from jsonb_array_elements(payload -> 'lines') as l;

  if not found then
    raise exception 'INVALID_PAYLOAD: an order needs at least one line';
  end if;

  -- 5. CRM.
  insert into public.crm_activity (customer_id, intake_document_id, sales_order_id, activity_type, summary, amount, created_by)
  values (v_customer_id, v_doc_id, v_erp_id, 'po_received', payload #>> '{crm,po_received_summary}',
          (v_order ->> 'subtotal')::numeric, v_actor_id);
  if v_new then
    insert into public.crm_activity (customer_id, intake_document_id, sales_order_id, activity_type, summary, created_by)
    values (v_customer_id, v_doc_id, v_erp_id, 'customer_created', payload #>> '{crm,customer_created_summary}', v_actor_id);
  end if;

  -- 6. Order log (the date is the Calgary date).
  insert into public.order_log (
    order_date, intake_document_id, customer_id, customer_name, customer_po_number, so_number,
    subtotal, required_date, required_date_raw, approved_by, approved_by_email
  ) values (
    (now() at time zone 'America/Edmonton')::date, v_doc_id, v_customer_id,
    v_order ->> 'customer_name', v_order ->> 'customer_po_number', v_so_number,
    (v_order ->> 'subtotal')::numeric, (v_order ->> 'required_date')::date,
    v_order ->> 'required_date_raw', v_actor_id, v_actor_email
  );

  -- 7. Customer folder: the record now, the Storage copy after commit (copied_at stays null until then).
  insert into public.customer_folder_files (customer_id, intake_document_id, sales_order_id, folder, file_name, storage_path)
  values (v_customer_id, v_doc_id, v_erp_id, payload #>> '{folder,folder}', payload #>> '{folder,file_name}',
          payload #>> '{folder,storage_path}')
  returning id into v_folder_id;

  -- 8. Outbox: sent after commit.
  insert into public.outbox_emails (
    intake_document_id, sales_order_id, original_to, actual_to, from_address, subject, body,
    language, status, attempts
  ) values (
    v_doc_id, v_erp_id, payload #>> '{email,original_to}', payload #>> '{email,actual_to}',
    payload #>> '{email,from_address}', payload #>> '{email,subject}', payload #>> '{email,body}',
    coalesce(payload #>> '{email,language}', 'en'), 'pending', 0
  )
  returning id into v_outbox_id;

  -- 9. Audit.
  insert into public.activity_log (actor_id, actor_email, action, intake_document_id, details)
  values (v_actor_id, v_actor_email, 'order_approved', v_doc_id, jsonb_build_object(
    'so_number', v_so_number,
    'customer_id', v_customer_id,
    'new_customer', v_new,
    'erp_order_id', v_erp_id,
    'snapshot', payload -> 'snapshot'
  ));

  -- 10. The intake document is approved.
  update public.intake_documents
  set status = 'approved',
      approved_by = v_actor_id,
      approved_at = now(),
      customer_id = v_customer_id,
      validated_json = coalesce(payload #> '{snapshot,validated}', validated_json),
      flags = coalesce(payload -> 'flags', flags)
  where id = v_doc_id;

  return jsonb_build_object(
    'so_number', v_so_number, 'customer_id', v_customer_id, 'new_customer', v_new,
    'erp_order_id', v_erp_id, 'folder_file_id', v_folder_id, 'outbox_email_id', v_outbox_id,
    'already_approved', false
  );
end;
$$;

comment on function public.approve_order(jsonb) is
  'Approve: writes ERP order + lines, CRM activity (+ new customer), order log, folder record, outbox email, audit entry and the approved status in one transaction. Idempotent per document. service_role only.';

revoke execute on function public.approve_order(jsonb) from public, anon, authenticated;
grant execute on function public.approve_order(jsonb) to service_role;
