-- Phase 1 cleanup.
--
-- 1. activity_log.id and activity_log.hash get placeholder defaults so the
--    generated insert types make them optional. The hash-chain trigger
--    (activity_log_set_hash) still overwrites both on every insert: id comes
--    from the sequence after the advisory lock, hash from sha256.
-- 2. activity_log_row_hash() is only called by SECURITY DEFINER code, so no
--    API role needs to run it. Supabase's default grants gave it to
--    service_role; take that away.

alter table public.activity_log alter column id set default 0;
alter table public.activity_log alter column hash set default '';

comment on column public.activity_log.id is
  'Assigned by the activity_log_hash_chain trigger. The default 0 is a placeholder and is always overwritten.';
comment on column public.activity_log.hash is
  'sha256(prev_hash || row contents), set by the activity_log_hash_chain trigger. The default is a placeholder and is always overwritten.';

revoke execute on function public.activity_log_row_hash(text, bigint, timestamptz, uuid, text, text, uuid, jsonb)
  from service_role;
