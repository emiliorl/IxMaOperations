-- Teams are also leaving tools: add "used to use it" as a state of a team tool.
-- Run once in the Supabase SQL editor AFTER 20261029002600_team_tools.sql.
-- Why they stopped (a few fixed reasons and a note) lives inside the encrypted details, like the rest of the text.

alter table public.team_tools drop constraint if exists team_tools_state_check;
alter table public.team_tools
  add constraint team_tools_state_check check (state in ('using', 'connected', 'wish', 'former'));
