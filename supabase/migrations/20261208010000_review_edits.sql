-- Phase 5: review screen edits.
-- current_json: the operator-edited extraction (plus review overrides such as
--   tax_province / customer_override / new_customer). Null until the first edit;
--   extracted_json is never changed, so the original stays available.
-- email_draft: the operator's edits to the confirmation email ({subject, body}).
--   Null until edited; the email is otherwise built from the validated order.
-- Existing table grants and RLS (authenticated: select only) cover the new columns.

alter table public.intake_documents
  add column current_json jsonb check (current_json is null or jsonb_typeof(current_json) = 'object'),
  add column email_draft  jsonb check (email_draft is null or jsonb_typeof(email_draft) = 'object');

comment on column public.intake_documents.current_json is
  'Operator-edited extraction plus review overrides; null until the first edit.';
comment on column public.intake_documents.email_draft is
  'Operator edits to the confirmation email {subject, body}; null until edited.';
