-- ============================================================================
-- 0010 · random_token() without pgcrypto. On Supabase, pgcrypto lives in the
-- "extensions" schema, so gen_random_bytes() wasn't found from functions that pin
-- search_path to public (sending a pay app, creating an invoice). This version uses
-- core gen_random_uuid() (pg_strong_random): 32 random bytes, URL-safe.
-- ============================================================================
create or replace function public.random_token() returns text
language sql volatile set search_path = public, pg_catalog as $$
  select rtrim(translate(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '+/', '-_'), '=')
$$;
