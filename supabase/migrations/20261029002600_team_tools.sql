-- AI tools each team uses, has connected, or would like to connect.
-- Run once in the Supabase SQL editor AFTER 20261029002500_item_access.sql.
--
-- One row = one tool a person told us about (Claude, ChatGPT, a plugin, ...). It may be tied to the
-- problems it helps with, or to none: that link is optional and lives inside the encrypted details.
--
-- The name, link, what it is used for, what it connects to, the expectation and the linked problems
-- are ENCRYPTED by the app in one JSON value, like the rest of the portal's content. Only the short
-- fixed choices stay readable, because the owner's summary counts them.
--
-- Who sees what:
--   * a person adds tools for a team folder they can open (or for no team), and sees and removes their own;
--   * the owner reads all of them.

create table public.team_tools (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,   -- the team; null = no team
  user_id uuid not null references public.profiles(id) on delete cascade,
  state text not null check (state in ('using', 'connected', 'wish')),       -- uses it / already connected / would like to connect
  kind text not null check (kind in ('app', 'plugin', 'other')),             -- an app, a plugin or connector, anything else
  plan text not null default 'unknown' check (plan in ('free', 'paid', 'unknown')),
  details text not null check (char_length(details) <= 40000),               -- encrypted JSON
  created_at timestamptz not null default now()
);
create index team_tools_project_idx on public.team_tools (project_id, created_at desc);
create index team_tools_user_idx on public.team_tools (user_id);

alter table public.team_tools enable row level security;

create policy team_tools_read on public.team_tools for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));

create policy team_tools_create on public.team_tools for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_admin() or public.can_access_department(project_id, department_id))
  );

create policy team_tools_delete on public.team_tools for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.team_tools from anon, authenticated;
grant select, insert, delete on public.team_tools to authenticated;   -- narrowed by the policies above
