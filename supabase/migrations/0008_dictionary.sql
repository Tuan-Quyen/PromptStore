-- 0008_dictionary.sql — the dictionary: 4 read-only reference tables and replace_dictionary (story DICT, AC7).
-- Design: .team/system-design/dictionary-generator.md § Data and migrations; ADR-0023.
-- User decision 2026-12-19: "dictionary phải lưu ở supabase chứ."
--
-- EXPAND ONLY: new objects, no change to an existing table. The tables start empty; the data comes from
-- supabase/seed/dictionary.json through replace_dictionary (npm run dictionary:seed -- --apply, DICT-T8).
--   - Reference data shared by every signed-in user: no user_id. RLS on, one select policy per table for
--     authenticated. anon reads nothing. No app role writes; service_role gets select, insert, delete.
--   - Supabase's default privileges grant every table privilege to anon, authenticated and service_role, and
--     Postgres grants execute to public: both are revoked first, then granted back by name.
--   - replace_dictionary(doc) swaps the whole dictionary in one transaction: any error, including counts that
--     differ from doc.counts, leaves the old rows in place. Two runs at once: the later one fails on a unique
--     key and rolls back; run it again.
--   - Checks mirror shared/dictionary.ts:DictionarySeed. Printable ASCII = '!' to '~', plus inner spaces.
--     The app refuses the whole dictionary over one bad row, so meaning and note follow JavaScript: no character
--     that trim() removes at either end, and length in UTF-16 units (an emoji counts 2).
--   - A section without keywords, or a domain without sections, breaks the app too. A row check cannot see that:
--     replace_dictionary raises dictionary_empty_section; for dashboard edits see docs/runbook.md.
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004..0007) or the SQL editor. Never supabase db push: the remote history uses timestamp
-- versions that do not match 0001..0008 (ADR-0009). One transaction either way: an error leaves nothing changed.
-- Release order: 0008, seed, npm run test:live, then the build. Builds before it never name these tables.
--
-- Locks and duration: new objects only, so no existing table is locked or scanned; milliseconds at any size of
-- the existing data. The seed (1,619 rows) locks only dictionary rows; readers keep seeing the old dictionary
-- until it commits.
--
-- Rollback: supabase/rollback/0008_dictionary.down.sql (drops the function and tables; seed again after re-apply).
--
-- Tests: supabase/tests/dictionary.sql (local/throwaway DB only); after apply and seed, npm run test:live
-- ('schema: migration 0008 applied' and the dictionary case in supabase/tests/rls.live.test.ts).

set local lock_timeout = '5s';

-- 1. Tables. position is the display order inside the parent, from 1.
create table public.dictionary_domains (
  slug text not null,
  name text not null,
  group_name text not null,
  position smallint not null,
  constraint dictionary_domains_pkey primary key (slug),
  constraint dictionary_domains_name_key unique (name),
  constraint dictionary_domains_position_key unique (position),
  constraint dictionary_domains_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 64),
  constraint dictionary_domains_name_check check (name ~ '^[!-~]([ -~]*[!-~])?$' and char_length(name) <= 64),
  constraint dictionary_domains_group_check check (
    group_name in ('Technical', 'Product and management', 'Data and AI', 'Creative and content', 'Business')),
  constraint dictionary_domains_position_check check (position >= 1)
);

create table public.dictionary_sections (
  domain_slug text not null,
  name text not null,
  position smallint not null,
  constraint dictionary_sections_pkey primary key (domain_slug, name),
  constraint dictionary_sections_position_key unique (domain_slug, position),
  constraint dictionary_sections_domain_fkey foreign key (domain_slug)
    references public.dictionary_domains (slug) on delete cascade,
  constraint dictionary_sections_name_check check (name ~ '^[!-~]([ -~]*[!-~])?$' and char_length(name) <= 64),
  constraint dictionary_sections_position_check check (position >= 1)
);

-- Core technical sections that another domain shares. core_slug is a constant, there only for the foreign key.
create table public.dictionary_core_links (
  domain_slug text not null,
  core_slug text not null default 'core-technical',
  section_name text not null,
  position smallint not null,
  constraint dictionary_core_links_pkey primary key (domain_slug, section_name),
  constraint dictionary_core_links_position_key unique (domain_slug, position),
  constraint dictionary_core_links_domain_fkey foreign key (domain_slug)
    references public.dictionary_domains (slug) on delete cascade,
  constraint dictionary_core_links_section_fkey foreign key (core_slug, section_name)
    references public.dictionary_sections (domain_slug, name) on delete cascade,
  constraint dictionary_core_links_core_check check (core_slug = 'core-technical' and domain_slug <> core_slug),
  constraint dictionary_core_links_position_check check (position >= 1)
);
create index dictionary_core_links_section_idx on public.dictionary_core_links (core_slug, section_name);

create table public.dictionary_keywords (
  domain_slug text not null,
  section_name text not null,
  keyword text not null,
  position smallint not null,
  meaning text not null,
  note text not null,
  constraint dictionary_keywords_pkey primary key (domain_slug, keyword),
  -- Its index also serves the foreign key.
  constraint dictionary_keywords_position_key unique (domain_slug, section_name, position),
  constraint dictionary_keywords_section_fkey foreign key (domain_slug, section_name)
    references public.dictionary_sections (domain_slug, name) on delete cascade,
  constraint dictionary_keywords_keyword_check check (keyword ~ '^[!-~]([ -~]*[!-~])?$' and char_length(keyword) <= 64),
  constraint dictionary_keywords_position_check check (position >= 1),
  -- btrim's list is the 25 characters JavaScript's trim() removes; regexp_replace keeps the 2-unit characters.
  constraint dictionary_keywords_meaning_check check (
    meaning <> '' and meaning = btrim(meaning, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF')
    and char_length(meaning) + char_length(regexp_replace(meaning, '[^\U00010000-\U0010FFFF]', '', 'g')) <= 500),
  constraint dictionary_keywords_note_check check (
    note <> '' and note = btrim(note, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF')
    and char_length(note) + char_length(regexp_replace(note, '[^\U00010000-\U0010FFFF]', '', 'g')) <= 500)
);
-- No keyword twice in a domain, whatever its case.
create unique index dictionary_keywords_lower_key on public.dictionary_keywords (domain_slug, lower(keyword));

-- 2. Access: signed-in users read, nobody in the app writes.
alter table public.dictionary_domains enable row level security;
alter table public.dictionary_sections enable row level security;
alter table public.dictionary_core_links enable row level security;
alter table public.dictionary_keywords enable row level security;

create policy dictionary_domains_select on public.dictionary_domains for select to authenticated using (true);
create policy dictionary_sections_select on public.dictionary_sections for select to authenticated using (true);
create policy dictionary_core_links_select on public.dictionary_core_links for select to authenticated using (true);
create policy dictionary_keywords_select on public.dictionary_keywords for select to authenticated using (true);

revoke all on public.dictionary_domains, public.dictionary_sections, public.dictionary_core_links, public.dictionary_keywords
  from public, anon, authenticated, service_role;
grant select on public.dictionary_domains, public.dictionary_sections, public.dictionary_core_links, public.dictionary_keywords
  to authenticated;
grant select, insert, delete on public.dictionary_domains, public.dictionary_sections, public.dictionary_core_links, public.dictionary_keywords
  to service_role;

-- 3. Replace the whole dictionary with doc (shared/dictionary.ts:DictionarySeed). Returns the row counts.
create function public.replace_dictionary(doc jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  counts jsonb;
  empties text;
begin
  -- Cascades to sections, core links and keywords. The WHERE is always true: Supabase's API role loads
  -- pg-safeupdate, which rejects a DELETE without one.
  delete from public.dictionary_domains where slug is not null;

  insert into public.dictionary_domains (slug, name, group_name, position)
  select d ->> 'slug', d ->> 'name', d ->> 'group', d_pos
    from jsonb_array_elements(doc -> 'domains') with ordinality as ds (d, d_pos);

  insert into public.dictionary_sections (domain_slug, name, position)
  select d ->> 'slug', s ->> 'name', s_pos
    from jsonb_array_elements(doc -> 'domains') as ds (d)
   cross join lateral jsonb_array_elements(d -> 'sections') with ordinality as ss (s, s_pos);

  insert into public.dictionary_core_links (domain_slug, section_name, position)
  select d ->> 'slug', c, c_pos
    from jsonb_array_elements(doc -> 'domains') as ds (d)
   cross join lateral jsonb_array_elements_text(d -> 'core') with ordinality as cs (c, c_pos);

  insert into public.dictionary_keywords (domain_slug, section_name, keyword, position, meaning, note)
  select d ->> 'slug', s ->> 'name', k ->> 'keyword', k_pos, k ->> 'meaning', k ->> 'note'
    from jsonb_array_elements(doc -> 'domains') as ds (d)
   cross join lateral jsonb_array_elements(d -> 'sections') as ss (s)
   cross join lateral jsonb_array_elements(s -> 'keywords') with ordinality as ks (k, k_pos);

  counts := jsonb_build_object(
    'domains', (select count(*) from public.dictionary_domains),
    'sections', (select count(*) from public.dictionary_sections),
    'coreLinks', (select count(*) from public.dictionary_core_links),
    'keywords', (select count(*) from public.dictionary_keywords));

  -- The error rolls back the delete and the inserts: the old dictionary stays.
  if counts is distinct from (doc -> 'counts') or (counts ->> 'domains')::int = 0 then
    raise exception 'dictionary_count_mismatch'
      using detail = format('document says %s, tables hold %s', coalesce(doc ->> 'counts', 'nothing'), counts);
  end if;

  select string_agg(e.label, ', ' order by e.label) into empties
    from (select s.domain_slug || ' / ' || s.name as label
            from public.dictionary_sections s
           where not exists (select 1 from public.dictionary_keywords k
                              where k.domain_slug = s.domain_slug and k.section_name = s.name)
          union all
          select d.slug from public.dictionary_domains d
           where not exists (select 1 from public.dictionary_sections s where s.domain_slug = d.slug)) e;
  if empties is not null then
    raise exception 'dictionary_empty_section'
      using detail = format('no keywords or sections in: %s', empties);
  end if;
  return counts;
end;
$$;

revoke execute on function public.replace_dictionary(jsonb) from public, anon, authenticated;
grant execute on function public.replace_dictionary(jsonb) to service_role;
