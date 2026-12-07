-- Phase 1: demo reset.
-- Clears the workflow, mock-system, AI-call and audit tables, removes customers
-- created by intake, and restarts SO numbering. Seed data is left intact.
-- Storage objects are deleted separately by scripts/reset-demo.ts (Storage API).
--
-- This is the only path allowed to clear activity_log. It uses TRUNCATE, which
-- does not fire the row-level append-only trigger. Callable with the secret key
-- (service_role) only.

create function public.reset_demo()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  truncate table
    public.activity_log,
    public.ai_calls,
    public.outbox_emails,
    public.customer_folder_files,
    public.order_log,
    public.crm_activity,
    public.erp_sales_order_lines,
    public.erp_sales_orders,
    public.intake_documents
  restart identity;

  delete from public.customers where source = 'intake';

  perform setval('public.so_number_seq', 1, false);
end;
$$;

comment on function public.reset_demo() is
  'Demo reset: clears workflow, mock systems, ai_calls and activity_log; keeps seed data. service_role only.';

revoke execute on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;
