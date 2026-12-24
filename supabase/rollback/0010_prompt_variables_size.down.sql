-- 0010_prompt_variables_size.down.sql — rollback of 0010: drops the size cap on prompts.variables.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: any time; no build depends on the check. Data: untouched. Hosted effect: values over 40,000,000 bytes are
-- accepted again; the object check of 0003 stays.
-- Locks: ACCESS EXCLUSIVE on prompts until commit; catalog only, ms.

set local lock_timeout = '5s';

alter table public.prompts drop constraint if exists prompts_variables_size_check;
