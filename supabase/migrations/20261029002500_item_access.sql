-- Share ONE plan item with a person, without opening the whole folder it lives in.
-- Run once in the Supabase SQL editor AFTER 20261029002400_needs_info_status.sql.
--
-- Example: someone in Interiores needs only DW-4 from the DW folder. Give them the
-- Interiores folder as usual, leave DW off their folders, and tick DW-4 for them.
--
-- What a grant gives: the person can SEE that plan item, and send check-ins on it.
-- It does NOT open the folder: the folder's other items, its tickets, its files and
-- its name stay invisible. Only the owner can grant or revoke.

create table public.project_member_milestones (
  project_id uuid not null,
  user_id uuid not null,
  milestone_id uuid not null references public.project_milestones(id) on delete cascade,
  primary key (user_id, milestone_id),
  -- the person must be on the project
  foreign key (project_id, user_id) references public.project_members (project_id, user_id) on delete cascade
);
create index project_member_milestones_project_idx on public.project_member_milestones (project_id, user_id);
create index project_member_milestones_milestone_idx on public.project_member_milestones (milestone_id);

alter table public.project_member_milestones enable row level security;
create policy project_member_milestones_read on public.project_member_milestones for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));
create policy project_member_milestones_admin on public.project_member_milestones for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.project_member_milestones from anon, authenticated;
grant select, insert, update, delete on public.project_member_milestones to authenticated; -- narrowed by the policies above

-- Is this plan item shared with me directly? (security definer: reads only MY grants)
create function public.has_milestone_grant(p_milestone uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.project_member_milestones g
    where g.milestone_id = p_milestone and g.user_id = (select auth.uid())
  )
$$;
revoke execute on function public.has_milestone_grant(uuid) from public, anon;
grant execute on function public.has_milestone_grant(uuid) to authenticated;

-- Plan items: folder access as before, OR shared directly. Hidden items stay hidden.
drop policy if exists project_milestones_read on public.project_milestones;
create policy project_milestones_read on public.project_milestones for select to authenticated
  using (
    public.is_admin()
    or (not is_hidden and (public.can_access_department(project_id, department_id) or public.has_milestone_grant(id)))
  );

-- Check-ins: allowed on a plan item shared with me, even though I lack its folder.
drop policy if exists problem_followups_create on public.problem_followups;
create policy problem_followups_create on public.problem_followups for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      public.is_admin()
      or public.can_access_department(project_id, department_id)
      or public.has_milestone_grant(milestone_id)
    )
    and exists (
      select 1 from public.project_milestones m
      where m.id = milestone_id
        and m.project_id = problem_followups.project_id
        and m.department_id is not distinct from problem_followups.department_id
    )
  );
