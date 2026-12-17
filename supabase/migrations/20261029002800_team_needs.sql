-- What each person hopes to get from AI tools, where they see their team's gaps, where they struggle and what
-- they want to learn: the input for each team's training session.
-- Run once in the Supabase SQL editor AFTER 20261029002700_team_tools_former.sql.
--
-- One row = one person's answer for one team. Sending again replaces it (the app deletes the old row first).
-- The text and the ticked reasons are ENCRYPTED by the app in one JSON value, like the rest of the portal's
-- content. Only the 1-5 comfort score stays readable, because the owner averages it per team.
--
-- Who sees what: a person writes, reads and replaces their own answer for a team folder they can open
-- (or for no team); the owner reads all of them.

create table public.team_needs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,   -- the team; null = no team
  user_id uuid not null references public.profiles(id) on delete cascade,
  comfort smallint check (comfort between 1 and 5),                          -- how comfortable they feel using AI at work
  details text not null check (char_length(details) <= 40000),               -- encrypted JSON
  created_at timestamptz not null default now()
);
create index team_needs_project_idx on public.team_needs (project_id, created_at desc);
create index team_needs_user_idx on public.team_needs (user_id);

alter table public.team_needs enable row level security;

create policy team_needs_read on public.team_needs for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));

create policy team_needs_create on public.team_needs for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_admin() or public.can_access_department(project_id, department_id))
  );

create policy team_needs_delete on public.team_needs for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.team_needs from anon, authenticated;
grant select, insert, delete on public.team_needs to authenticated;   -- narrowed by the policies above
