-- TRI web platform · access rules for Supabase.
--
-- Model: accounts are created by invitation (public sign-up disabled) and see only the SECTIONS an administrator
-- has opened to them, from the "Accesos" page. Three sections: intelligence (scorecard, radar, links...), amazon
-- (Vendor sales, Amazon.es pages) and marketing (retail marketing), each to `view` or `edit`. An administrator
-- (section `admin`) has everything. A new account has nothing until somebody gives it access.
-- The rules are enforced here, row by row, for every read and write that comes from the web: hiding a menu
-- button is only presentation. The jobs write with the database connection string (GitHub secret
-- TRI_DATABASE_URL), which bypasses RLS as the table owner.
--
-- Applied automatically by `python -m tri.cli init-db` on Supabase (and by the "Supabase: preparar" workflow);
-- it can also be pasted into the SQL editor. Idempotent. It covers EVERY table in the public schema: a table
-- added by a future module that is not in the list of section_of below is readable only by administrators.
--
-- First run: every account that already exists keeps what it had (all sections, edit). If there is exactly one
-- account it also becomes administrator. With several, the owner names the first administrator once, in the SQL
-- editor of Supabase:   select public.tri_make_admin('email@of.the.account');

-- Changes are applied only where they are missing: enabling RLS, (re)creating a policy and altering a view each
-- need an exclusive lock, which waits behind any open read (the web app, a long job). Skipping what is already in
-- place means a routine run takes no such lock, and lock_timeout makes a blocked run fail fast instead of hanging.
set local lock_timeout = '15s';

-- First run only (the function below does not exist yet): nobody who works with TRI today is locked out.
do $$
begin
  if to_regprocedure('auth.uid()') is null or to_regclass('public.user_access') is null then
    raise notice 'auth.uid() or user_access not found: access by section skipped, only the owner can read';
    return;
  end if;
  if to_regprocedure('public.tri_can(text[],boolean)') is null and not exists (select 1 from public.user_access) then
    insert into public.user_access (user_id, section, level)
      select u.id::text, s, 'edit' from auth.users u cross join unnest(array['intelligence', 'amazon', 'marketing']) s;
    if (select count(*) from auth.users) = 1 then
      insert into public.user_access (user_id, section, level) select u.id::text, 'admin', 'edit' from auth.users u;
    end if;
  end if;

  -- May the signed-in user open one of these sections (or change its data)? Used by every rule below.
  execute $f$
    create or replace function public.tri_can(sections text[], to_edit boolean default false) returns boolean
    language sql stable security definer set search_path = '' as $body$
      select exists (select 1 from public.user_access a
                     where a.user_id = (select auth.uid())::text
                       and (a.section = 'admin' or (a.section = any (sections) and (not to_edit or a.level = 'edit'))))
    $body$ $f$;

  -- What the signed-in user can open: the web builds the main menu with it.
  execute $f$
    create or replace function public.tri_my_access() returns table (section text, level text)
    language sql stable security definer set search_path = '' as $body$
      select a.section::text, a.level::text from public.user_access a where a.user_id = (select auth.uid())::text
    $body$ $f$;

  -- Accesos page: every account with its access. Administrators only.
  execute $f$
    create or replace function public.tri_users()
    returns table (id text, email text, created_at timestamptz, last_sign_in_at timestamptz, access jsonb)
    language plpgsql stable security definer set search_path = '' as $body$
    begin
      if not public.tri_can(array['admin']) then
        raise exception 'Solo un administrador puede ver los accesos.' using errcode = '42501';
      end if;
      return query select u.id::text, u.email::text, u.created_at, u.last_sign_in_at,
          coalesce((select jsonb_object_agg(a.section, a.level) from public.user_access a where a.user_id = u.id::text), '{}'::jsonb)
        from auth.users u order by u.created_at;
    end $body$ $f$;

  -- Accesos page: gives, changes or removes (new_level null) one section of one account. Administrators only, and
  -- never on their own administrator row, so there is always at least one left.
  execute $f$
    create or replace function public.tri_set_access(target text, target_section text, new_level text) returns void
    language plpgsql security definer set search_path = '' as $body$
    begin
      lock table public.user_access in share row exclusive mode;   -- two administrators at once: one after the other
      if not public.tri_can(array['admin']) then
        raise exception 'Solo un administrador puede cambiar los accesos.' using errcode = '42501';
      end if;
      if target_section is null or target_section not in ('intelligence', 'amazon', 'marketing', 'admin') then
        raise exception 'Sección desconocida.' using errcode = '22023';
      end if;
      if new_level is not null and new_level not in ('view', 'edit') then
        raise exception 'Nivel de acceso desconocido.' using errcode = '22023';
      end if;
      if target_section = 'admin' and target = (select auth.uid())::text then
        raise exception 'No puedes quitarte el permiso de administrador a ti mismo.' using errcode = '22023';
      end if;
      if not exists (select 1 from auth.users u where u.id::text = target) then
        raise exception 'Esa cuenta no existe.' using errcode = '22023';
      end if;
      if new_level is null then
        delete from public.user_access a where a.user_id = target and a.section = target_section;
      else
        insert into public.user_access as a (user_id, section, level, updated_at, updated_by)
          values (target, target_section, case when target_section = 'admin' then 'edit' else new_level end, now(), (select auth.uid())::text)
          on conflict (user_id, section) do update set level = excluded.level, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
      end if;
    end $body$ $f$;

  -- For the owner, from the SQL editor: names an administrator. Nobody can call it from the web.
  execute $f$
    create or replace function public.tri_make_admin(account_email text) returns text
    language plpgsql security definer set search_path = '' as $body$
    declare uid text;
    begin
      select u.id::text into uid from auth.users u where lower(u.email) = lower(trim(account_email));
      if uid is null then raise exception 'No hay ninguna cuenta con ese email.'; end if;
      insert into public.user_access (user_id, section, level) values (uid, 'admin', 'edit') on conflict (user_id, section) do nothing;
      return 'Hecho: esa cuenta es administradora de TRI.';
    end $body$ $f$;

  revoke all on function public.tri_can(text[], boolean), public.tri_my_access(), public.tri_users(),
    public.tri_set_access(text, text, text), public.tri_make_admin(text) from public, anon, authenticated;
  grant execute on function public.tri_can(text[], boolean), public.tri_my_access(), public.tri_users(),
    public.tri_set_access(text, text, text) to authenticated;
end $$;

-- Which sections read each table, and which one writes it from the web (null = nobody: only the jobs write it).
create temporary table section_of on commit drop as
  select * from (values
    -- Product Master: names, photos and categories are used by every section.
    ('brands', '{intelligence,amazon,marketing}'::text[], null::text), ('categories', '{intelligence,amazon,marketing}', null),
    ('products', '{intelligence,amazon,marketing}', null), ('model_equivalences', '{intelligence,amazon,marketing}', null),
    ('product_categories', '{intelligence,amazon,marketing}', null), ('product_variants', '{intelligence,amazon,marketing}', null),
    ('retailers', '{intelligence,amazon,marketing}', null),
    -- Public data of the retailers' pages: the scorecard and the Amazon section are both built on it.
    ('retailer_listings', '{intelligence,amazon}', null), ('url_history', '{intelligence,amazon}', null),
    ('listing_observations', '{intelligence,amazon}', null), ('price_observations', '{intelligence,amazon}', null),
    ('scraping_runs', '{intelligence,amazon}', null), ('keywords', '{intelligence,amazon}', null),
    ('amazon_search_terms', '{intelligence,amazon}', null), ('amazon_catalog_items', '{intelligence,amazon}', null),
    ('amazon_catalog_observations', '{intelligence,amazon}', null), ('amazon_page_observations', '{intelligence,amazon}', null),
    ('amazon_offer_observations', '{intelligence,amazon}', null), ('amazon_reviews', '{intelligence,amazon}', null),
    ('amazon_image_texts', '{intelligence,amazon}', null), ('amazon_content_languages', '{intelligence,amazon}', null),
    ('amazon_asin_links', '{intelligence,amazon}', 'amazon'),
    ('target_assortment', '{intelligence}', 'intelligence'), ('notification_events', '{intelligence}', null),
    -- Our own Amazon figures (sales, traffic, stock, margin).
    ('amazon_vendor_metrics', '{amazon}', null), ('amazon_report_requests', '{amazon}', null),
    ('marketing_stores', '{marketing}', 'marketing'), ('marketing_projects', '{marketing}', 'marketing'),
    ('marketing_displays', '{marketing}', 'marketing'), ('marketing_models', '{marketing}', 'marketing'),
    ('marketing_dummies', '{marketing}', 'marketing'), ('marketing_actions', '{marketing}', 'marketing'),
    ('marketing_movements', '{marketing}', 'marketing'),
    -- Internal: administrators only (the web changes user_access through tri_set_access).
    ('user_access', '{admin}', null), ('page_checkpoints', '{admin}', null), ('extraction_errors', '{admin}', null),
    ('notification_cursors', '{admin}', null)
  ) as v(tablename, readers, writer);

do $$
declare t text; r text[]; w text; p record; can text; can_edit text; ready boolean := to_regprocedure('public.tri_can(text[],boolean)') is not null;
begin
  for t, r, w in select x.tablename, coalesce(s.readers, '{admin}'), s.writer
                 from pg_tables x left join section_of s on s.tablename = x.tablename
                 where x.schemaname = 'public'
                   and x.tablename not in ('notification_settings', 'notification_subscriptions', 'notification_deliveries')
  loop
    if not (select c.relrowsecurity from pg_class c where c.oid = format('public.%I', t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    -- Nobody deletes from the web: a removed row is marked as inactive.
    execute format('revoke delete, truncate, references, trigger on public.%I from authenticated', t);
    if w is null then
      execute format('revoke insert, update on public.%I from authenticated', t);
    else
      execute format('grant insert, update on public.%I to authenticated', t);
    end if;
    execute format('grant select on public.%I to authenticated', t);

    -- The name of a rule carries its content, so a change in the list above replaces it. Any other rule of TRI on
    -- the table goes (rules add up: the old "every signed-in user reads" would leave the table open).
    can := format('(select public.tri_can(%L::text[]))', r);
    can_edit := format('(select public.tri_can(%L::text[], true))', array[w]);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t and policyname like 'tri\_%'
               and not (ready and policyname = any (array['tri_read_' || array_to_string(r, '_'), 'tri_insert_' || coalesce(w, ''), 'tri_update_' || coalesce(w, '')]))
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    continue when not ready;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'tri_read_' || array_to_string(r, '_')) then
      execute format('create policy %I on public.%I for select to authenticated using (%s)', 'tri_read_' || array_to_string(r, '_'), t, can);
    end if;
    continue when w is null;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'tri_insert_' || w) then
      execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'tri_insert_' || w, t, can_edit);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'tri_update_' || w) then
      execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'tri_update_' || w, t, can_edit, can_edit);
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
