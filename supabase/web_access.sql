-- TRI web platform · access rules for Supabase.
--
-- Model: only signed-in users (accounts invited by the admin; public sign-up disabled) can READ.
-- Nobody writes through the web API: the jobs write with the database connection string, which is kept as
-- the GitHub secret TRI_DATABASE_URL and bypasses RLS as the table owner.
--
-- Applied automatically by `python -m tri.cli init-db` on Supabase (and by the "Supabase: preparar" workflow);
-- it can also be pasted into the SQL editor. Idempotent. It covers EVERY table in the public schema, so tables
-- added by future modules are locked down the next time init-db runs (Supabase would otherwise let the
-- anonymous key read new tables).

-- Changes are applied only where they are missing: enabling RLS, (re)creating a policy and altering a view each
-- need an exclusive lock, which waits behind any open read (the web app, a long job). Skipping what is already in
-- place means a routine run takes no such lock, and lock_timeout makes a blocked run fail fast instead of hanging.
set local lock_timeout = '15s';

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    if not (select c.relrowsecurity from pg_class c where c.oid = format('public.%I', t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies p
                   where p.schemaname = 'public' and p.tablename = t and p.policyname = 'tri_read_authenticated'
                     and p.cmd = 'SELECT' and p.roles = '{authenticated}' and p.qual = 'true') then
      execute format('drop policy if exists tri_read_authenticated on public.%I', t);
      execute format('create policy tri_read_authenticated on public.%I for select to authenticated using (true)', t);
    end if;
  end loop;

  -- Views read by the web app: run with the caller's rights (security_invoker), so the policies above apply.
  for t in select viewname from pg_views where schemaname = 'public'
  loop
    if not exists (select 1 from pg_class c where c.oid = format('public.%I', t)::regclass
                   and 'security_invoker=on' = any(coalesce(c.reloptions, '{}'))) then
      execute format('alter view public.%I set (security_invoker = on)', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
