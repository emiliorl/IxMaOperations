-- Post-implementation follow-up: how is each problem's solution working for the people using it?
-- Run once in the Supabase SQL editor AFTER 20261029002200_hide_milestones.sql.
--
-- One row = one person's check-in on one problem (one "round"). The form adapts to where the
-- person is ("using it for a while", "still testing", "not started yet"), so every column
-- except the stage can be empty.
--
-- The free text (what works, what gets in the way, a note) is ENCRYPTED by the app, like the
-- rest of the portal's content, and kept in one JSON value. The scores stay readable because
-- they are not sensitive and the owner wants to total and compare them.
--
-- Who sees what:
--   * a person writes their own check-in, only on a problem they can already see (their folders);
--   * a person reads only their own check-ins (so they can see what they already sent);
--   * the owner reads all of them. Nobody can edit or delete one after sending it.

create table public.problem_followups (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  milestone_id uuid not null references public.project_milestones(id) on delete cascade,
  department_id uuid,                              -- the problem's folder, copied from it by the app and checked below
  user_id uuid not null references public.profiles(id) on delete cascade,
  round integer not null check (round between 1 and 50),
  stage text not null check (stage in ('using', 'testing', 'not_started')),
  usage text check (usage in ('daily', 'several_week', 'weekly', 'rarely', 'not_used')),
  ease smallint check (ease between 1 and 5),
  hours_saved numeric(5, 1) check (hours_saved between 0 and 100),
  errors_level text check (errors_level in ('none', 'slight', 'moderate', 'significant')),
  errors_count integer check (errors_count between 0 and 100000),
  satisfaction smallint check (satisfaction between 1 and 5),
  expectation text check (expectation in ('met', 'partly', 'not_yet')),
  feedback text check (feedback is null or char_length(feedback) <= 40000),   -- encrypted JSON
  created_at timestamptz not null default now(),
  unique (milestone_id, user_id, round)
);
create index problem_followups_project_idx on public.problem_followups (project_id, created_at desc);
create index problem_followups_user_idx on public.problem_followups (user_id);

alter table public.problem_followups enable row level security;

create policy problem_followups_read on public.problem_followups for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));

-- The problem must be on this project, in the folder the row says, and visible to the person.
create policy problem_followups_create on public.problem_followups for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_admin() or public.can_access_department(project_id, department_id))
    and exists (
      select 1 from public.project_milestones m
      where m.id = milestone_id
        and m.project_id = problem_followups.project_id
        and m.department_id is not distinct from problem_followups.department_id
    )
  );

grant select, insert on public.problem_followups to authenticated;
