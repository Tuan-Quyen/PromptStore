-- 0008_dictionary.down.sql — rollback of 0008: drops replace_dictionary and the four dictionary tables
-- (with their policies, indexes and grants).
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: roll the app back to a build before DICT FIRST; later builds show the dictionary error state without the tables.
-- Data: every dictionary row is lost, nothing else refers to them. Re-apply 0008, then seed again from
-- supabase/seed/dictionary.json to restore it.
-- Locks: ACCESS EXCLUSIVE on the dictionary tables only, until commit; ms.

set local lock_timeout = '5s';

drop function if exists public.replace_dictionary(jsonb);

-- Children first, so no CASCADE is needed and an unexpected dependent object stops the rollback.
drop table if exists public.dictionary_keywords;
drop table if exists public.dictionary_core_links;
drop table if exists public.dictionary_sections;
drop table if exists public.dictionary_domains;
