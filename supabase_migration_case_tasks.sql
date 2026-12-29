begin;
create table if not exists public.case_task_events (
  request_id text not null references public.requests(id) on delete cascade,
  task_id uuid not null,
  version integer not null check (version > 0),
  title text not null check (char_length(title) between 1 and 200),
  done boolean not null,
  result text not null check (char_length(result) <= 2000),
  actor_name text not null,
  actor_email text not null,
  created_at timestamptz not null default now(),
  primary key (request_id, task_id, version)
);
alter table public.case_task_events enable row level security;
revoke all on public.case_task_events from public, anon, authenticated, service_role;
grant select, insert on public.case_task_events to service_role;
notify pgrst, 'reload schema';
commit;
