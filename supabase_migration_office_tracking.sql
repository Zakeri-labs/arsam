-- Apply before deploying the office board. One shared record per case.
begin;
create table if not exists public.office_tracking (
  request_id text primary key references public.requests(id) on delete cascade,
  seen_at timestamptz,
  timer_at timestamptz
);
alter table public.office_tracking enable row level security;
revoke all on public.office_tracking from public, anon, authenticated;
grant select, insert, update, delete on public.office_tracking to service_role;
notify pgrst, 'reload schema';
commit;
