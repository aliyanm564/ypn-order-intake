-- Phase 1: security.
-- * RLS on every table. authenticated may SELECT; anon gets nothing.
-- * No INSERT/UPDATE/DELETE policies: all writes go through server code using
--   the secret key (service_role) or SECURITY DEFINER functions.
-- * activity_log is append-only and hash-chained.

-- ---------------------------------------------------------------------------
-- Row Level Security + read-only policies for signed-in users
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'parts', 'customers', 'customer_part_xref', 'suppliers',
    'our_purchase_orders', 'our_purchase_order_lines',
    'intake_documents',
    'erp_sales_orders', 'erp_sales_order_lines', 'crm_activity', 'order_log',
    'customer_folder_files', 'outbox_emails',
    'activity_log', 'ai_calls'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (true)',
      'authenticated can read ' || t, t
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

-- anon: nothing at all.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;

-- authenticated: read only (RLS already blocks writes; this is defence in depth).
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
revoke all on all sequences in schema public from authenticated;

-- Functions are executable by PUBLIC by default; take that away. Functions that
-- a role needs are granted explicitly below and in later migrations.
revoke execute on all functions in schema public from public, authenticated;

grant execute on function public.next_so_number() to service_role;

-- Same rules for objects created by later migrations.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from authenticated;
alter default privileges in schema public revoke all on sequences from authenticated;
alter default privileges in schema public revoke execute on functions from authenticated;

-- Only reset_demo() (SECURITY DEFINER, runs as owner) may clear the audit log.
revoke truncate on public.activity_log from service_role, authenticated, anon;

-- ---------------------------------------------------------------------------
-- activity_log: append-only
-- ---------------------------------------------------------------------------

-- Row-level triggers fire for every role, including service_role. TRUNCATE does
-- not fire them, which is how reset_demo() clears the table.
create function public.activity_log_block_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'activity_log is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger activity_log_no_update_delete
  before update or delete on public.activity_log
  for each row execute function public.activity_log_block_changes();

-- ---------------------------------------------------------------------------
-- activity_log: hash chain
-- hash = sha256(prev_hash || canonical row contents), hex encoded.
-- ---------------------------------------------------------------------------

-- Canonical row contents: a JSON array of the row's fields, with the timestamp
-- rendered in UTC so the result does not depend on the session time zone.
create function public.activity_log_row_hash(
  p_prev_hash text,
  p_id bigint,
  p_at timestamptz,
  p_actor_id uuid,
  p_actor_email text,
  p_action text,
  p_intake_document_id uuid,
  p_details jsonb
)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      coalesce(p_prev_hash, '') || jsonb_build_array(
        p_id,
        to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        p_actor_id,
        p_actor_email,
        p_action,
        p_intake_document_id,
        p_details
      )::text,
      'sha256'
    ),
    'hex'
  );
$$;

-- SECURITY DEFINER so the chain does not depend on the inserting role's
-- privileges (sequence, pgcrypto, reading earlier rows).
create function public.activity_log_set_hash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialize inserts so two concurrent transactions can't both chain onto the
  -- same previous row. Held until the inserting transaction ends.
  perform pg_advisory_xact_lock(hashtext('public.activity_log.hash_chain'));

  -- Re-take the id after the lock, so id order always equals chain order.
  new.id := nextval(pg_get_serial_sequence('public.activity_log', 'id'));

  select l.hash into new.prev_hash
  from public.activity_log l
  order by l.id desc
  limit 1;

  new.hash := public.activity_log_row_hash(
    new.prev_hash, new.id, new.at, new.actor_id, new.actor_email,
    new.action, new.intake_document_id, new.details
  );
  return new;
end;
$$;

create trigger activity_log_hash_chain
  before insert on public.activity_log
  for each row execute function public.activity_log_set_hash();

-- The trigger assigns id itself (after taking the lock), so drop the serial
-- default to avoid burning two sequence values per row. Any id a caller
-- supplies is overwritten.
alter table public.activity_log alter column id drop default;

-- Walks the whole chain and reports the first broken row, if any.
-- Service role only.
create function public.verify_activity_log_chain()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.activity_log%rowtype;
  expected_prev text := null;
  rows_checked bigint := 0;
begin
  for r in select * from public.activity_log order by id loop
    rows_checked := rows_checked + 1;
    if r.prev_hash is distinct from expected_prev then
      return jsonb_build_object('valid', false, 'rows_checked', rows_checked,
        'first_bad_id', r.id, 'reason', 'prev_hash does not match previous row');
    end if;
    if r.hash is distinct from public.activity_log_row_hash(
      r.prev_hash, r.id, r.at, r.actor_id, r.actor_email,
      r.action, r.intake_document_id, r.details
    ) then
      return jsonb_build_object('valid', false, 'rows_checked', rows_checked,
        'first_bad_id', r.id, 'reason', 'hash does not match row contents');
    end if;
    expected_prev := r.hash;
  end loop;
  return jsonb_build_object('valid', true, 'rows_checked', rows_checked);
end;
$$;

revoke execute on function public.activity_log_block_changes() from public, anon, authenticated;
revoke execute on function public.activity_log_row_hash(text, bigint, timestamptz, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.activity_log_set_hash() from public, anon, authenticated;
revoke execute on function public.verify_activity_log_chain() from public, anon, authenticated;
grant execute on function public.verify_activity_log_chain() to service_role;
