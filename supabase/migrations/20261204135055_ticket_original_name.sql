-- Admin can correct participant names (wrong order, typos, missing accents).
-- original_name keeps the name as registered, set on the first edit only, so it can be restored.
-- NULL = never edited. Backwards compatible: nothing else reads or writes it.
alter table public.tickets add column original_name text;
