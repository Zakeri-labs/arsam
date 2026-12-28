begin;
create table if not exists public.office_alert_seen (
  request_id text not null references public.requests(id) on delete cascade,
  alert_key text not null check (octet_length(alert_key) between 1 and 1400),
  seen_at timestamptz not null default now(),
  primary key (request_id, alert_key)
);
alter table public.office_alert_seen enable row level security;
revoke all on public.office_alert_seen from public, anon, authenticated;
grant select, insert, update, delete on public.office_alert_seen to service_role;
notify pgrst, 'reload schema';
commit;
