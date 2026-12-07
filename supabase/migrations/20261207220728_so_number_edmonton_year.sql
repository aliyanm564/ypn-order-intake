-- SO numbers take the year in Calgary time (America/Edmonton) instead of UTC,
-- so an order approved on the evening of Dec 31 in Calgary keeps that year.
-- CREATE OR REPLACE keeps the existing grants (service_role only).

create or replace function public.next_so_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n bigint := nextval('public.so_number_seq');
begin
  return 'SO-' || to_char(now() at time zone 'America/Edmonton', 'YYYY') || '-'
    || case when n < 100000 then lpad(n::text, 5, '0') else n::text end;
end;
$$;

comment on function public.next_so_number() is
  'Returns the next sales order number, SO-<year in America/Edmonton>-<5-digit padded sequence>.';
