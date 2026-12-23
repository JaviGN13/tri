-- TRI web platform · access rules for Supabase.
--
-- Model: only signed-in users (accounts invited by the admin; public sign-up disabled) can READ.
-- Exception: the user's own notification rows (settings, subscriptions, inbox), which each user reads and writes
-- only for themselves (second block below), and the tables shared by the team (third block). Nobody else writes through the web API: the jobs write with the database connection string, which is kept as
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
             and tablename not in ('notification_settings', 'notification_subscriptions', 'notification_deliveries')
  loop
    if not (select c.relrowsecurity from pg_class c where c.oid = format('public.%I', t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    if t not in ('target_assortment', 'amazon_asin_links', 'marketing_stores', 'marketing_projects', 'marketing_displays',
                 'marketing_models', 'marketing_dummies', 'marketing_actions') then   -- written from the web, see the last block
      execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    end if;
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

-- Per-user notification tables: each signed-in user sees and changes ONLY their own rows (user_id = auth.uid()).
--   notification_settings, notification_subscriptions: read, create, change and delete their own.
--   notification_deliveries (inbox): read their own and mark them read (only the read_at column).
-- Never the shared read-all policy: one user must not see another user's email or preferences.
do $$
declare t text; own text := 'user_id = (select auth.uid())::text'; seq text;
begin
  if to_regprocedure('auth.uid()') is null then
    raise notice 'auth.uid() not found: per-user notification rules skipped (not a Supabase database)';
    return;
  end if;
  foreach t in array array['notification_settings', 'notification_subscriptions', 'notification_deliveries']
  loop
    continue when to_regclass(format('public.%I', t)) is null;
    if not (select c.relrowsecurity from pg_class c where c.oid = format('public.%I', t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t
               and p.policyname = 'tri_read_authenticated') then
      execute format('drop policy tri_read_authenticated on public.%I', t);
    end if;
    if t = 'notification_deliveries' then
      execute format('grant select on public.%I to authenticated', t);
      execute format('grant update (read_at) on public.%I to authenticated', t);
      if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t
                     and p.policyname = 'tri_own_read') then
        execute format('create policy tri_own_read on public.%I for select to authenticated using (%s)', t, own);
      end if;
      if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t
                     and p.policyname = 'tri_own_mark_read') then
        execute format('create policy tri_own_mark_read on public.%I for update to authenticated using (%s) '
                       'with check (%s)', t, own, own);
      end if;
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t
                     and p.policyname = 'tri_own_rows') then
        execute format('create policy tri_own_rows on public.%I for all to authenticated using (%s) with check (%s)',
                       t, own, own);
      end if;
      if t = 'notification_subscriptions' then
        seq := pg_get_serial_sequence(format('public.%I', t), 'id');
        if seq is not null then
          execute format('grant usage on sequence %s to authenticated', seq);
        end if;
      end if;
    end if;
  end loop;
end $$;

-- Team tables: one copy shared by everybody (target assortment; product chosen for an ASIN; Retail Marketing). Every signed-in user reads
-- them (rule above) and can add or change rows; nobody can delete them (the web marks a removed row as inactive).
do $$
declare t text;
begin
  foreach t in array array['target_assortment', 'amazon_asin_links', 'marketing_stores', 'marketing_projects', 'marketing_displays',
                 'marketing_models', 'marketing_dummies', 'marketing_actions']
  loop
    continue when to_regclass(format('public.%I', t)) is null;
    execute format('revoke delete, truncate on public.%I from authenticated', t);
    execute format('grant insert, update on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'tri_team_insert') then
      execute format('create policy tri_team_insert on public.%I for insert to authenticated with check (true)', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'tri_team_update') then
      execute format('create policy tri_team_update on public.%I for update to authenticated using (true) with check (true)', t);
    end if;
  end loop;
end $$;
