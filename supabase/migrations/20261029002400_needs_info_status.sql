-- "needs_info": the owner asked something and is waiting for the person's answer.
-- Run once in the Supabase SQL editor AFTER 20261029002300_followups.sql, and
-- BEFORE deploying the code that offers this status.
--
--   1. tickets may now be 'needs_info'.
--   2. A comment from anyone but the owner on such a ticket sends it back to
--      'open', so it never says "waiting on you" after the person has answered.
--      The status change is recorded in the project log by the existing trigger.

alter table public.tickets drop constraint if exists tickets_status_check;
alter table public.tickets add constraint tickets_status_check
  check (status in ('open', 'in_progress', 'needs_review', 'needs_info', 'resolved', 'closed'));

create function public.answer_needs_info() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.is_internal and not public.is_admin() then
    update public.tickets set status = 'open' where id = new.ticket_id and status = 'needs_info';
  end if;
  return new;
end $$;

revoke execute on function public.answer_needs_info() from public, anon, authenticated;

create trigger comments_answer_needs_info after insert on public.ticket_comments
  for each row execute function public.answer_needs_info();
