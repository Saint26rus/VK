-- Isolated, time-limited pilot for a harmless text file. No app entitlements.
create table private_delivery.account_download_pilot (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  file_id text not null check (file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  content_sha256 text not null check (content_sha256 ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);
alter table private_delivery.account_download_pilot enable row level security;
revoke all on private_delivery.account_download_pilot from public, anon, authenticated;
grant select on private_delivery.account_download_pilot to service_role;
create function public.tapli_account_download_pilot(p_user_id uuid)
returns table (folder_id text, file_id text, content_sha256 text)
language sql stable security invoker set search_path = '' as $$
  select p.folder_id, p.file_id, p.content_sha256
  from private_delivery.account_download_pilot p
  where p.user_id=p_user_id and p.expires_at>now();
$$;
revoke all on function public.tapli_account_download_pilot(uuid) from public, anon, authenticated;
grant execute on function public.tapli_account_download_pilot(uuid) to service_role;
