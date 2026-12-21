-- Isolated owner diagnostic, not an order, sale, approval or customer entitlement.
create table private_delivery.owner_ota_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  app_id uuid not null references private_delivery.drive_inventory(app_id) on delete restrict,
  folder_id text not null,
  file_id text not null,
  revision_id text not null check (revision_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint not null check (byte_size>0),
  expires_at timestamptz not null,
  unique (user_id,app_id),
  foreign key (app_id,content_sha256) references private_delivery.drive_audit(app_id,content_sha256) on delete restrict
);
create table private_delivery.owner_ota_sessions (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null references private_delivery.owner_ota_grants(id) on delete cascade,
  manifest_hash text not null unique check (manifest_hash ~ '^[0-9a-f]{64}$'),
  download_hash text not null unique check (download_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked boolean not null default false,
  check (manifest_hash<>download_hash),
  check (expires_at>created_at and expires_at<=created_at+interval '15 minutes')
);
alter table private_delivery.owner_ota_grants enable row level security;
alter table private_delivery.owner_ota_sessions enable row level security;
revoke all on private_delivery.owner_ota_grants,private_delivery.owner_ota_sessions from public,anon,authenticated,service_role;
grant select on private_delivery.owner_ota_grants to service_role;
grant select,insert,update on private_delivery.owner_ota_sessions to service_role;
-- Owner diagnostic uses only this narrowly scoped view; no broad inventory grants.
create view private_delivery.owner_ota_sources with (security_invoker=false) as
select g.id as grant_id,g.user_id,a.slug,a.name as title,
  d.catalog_bundle_identifier as bundle_identifier,
  d.catalog_bundle_version as bundle_version,g.folder_id,g.file_id,g.revision_id,
  g.byte_size,g.content_sha256,g.expires_at
from private_delivery.owner_ota_grants g
join private_delivery.drive_inventory d on d.app_id=g.app_id
join private_delivery.drive_audit audit on audit.app_id=g.app_id and audit.content_sha256=g.content_sha256
join public.apps a on a.id=g.app_id
join auth.users u on u.id=g.user_id
where a.slug='rutube' and not a.is_available
  and g.folder_id=d.folder_id and g.file_id=d.file_id
  and g.byte_size=d.listed_byte_size and g.byte_size=audit.byte_size
  and d.catalog_bundle_identifier=audit.bundle_identifier and d.catalog_bundle_version=audit.bundle_version
  and u.email_confirmed_at is not null and not u.is_anonymous
  and (u.banned_until is null or u.banned_until<=now())
  and g.expires_at>now();
revoke all on private_delivery.owner_ota_sources from public,anon,authenticated,service_role;
grant select on private_delivery.owner_ota_sources to service_role;
create function public.tapli_owner_ota_source(p_user_id uuid)
returns table (bundle_identifier text,bundle_version text,title text,folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path='' as $$
  select s.bundle_identifier,s.bundle_version,s.title,s.folder_id,s.file_id,s.revision_id,s.byte_size,s.content_sha256
  from private_delivery.owner_ota_sources s where s.user_id=p_user_id;
$$;
create function public.tapli_owner_ota_create(p_user_id uuid,p_manifest_hash text,p_download_hash text)
returns table (expires_at timestamptz)
language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_exp timestamptz; v_now timestamptz:=clock_timestamp();
begin
  if p_manifest_hash is null or p_download_hash is null or p_manifest_hash !~ '^[0-9a-f]{64}$' or p_download_hash !~ '^[0-9a-f]{64}$' or p_manifest_hash=p_download_hash then return; end if;
  -- Serialize session replacement for one owner.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select s.grant_id,least(s.expires_at,v_now+interval '15 minutes') into v_id,v_exp
    from private_delivery.owner_ota_sources s where s.user_id=p_user_id;
  if not found or v_exp<=clock_timestamp() then return; end if;
  update private_delivery.owner_ota_sessions set revoked=true where grant_id=v_id and not revoked;
  insert into private_delivery.owner_ota_sessions(grant_id,manifest_hash,download_hash,created_at,expires_at)
  values(v_id,p_manifest_hash,p_download_hash,v_now,v_exp);
  return query select v_exp;
end;
$$;
create function public.tapli_owner_ota_resolve(p_scope text,p_token_hash text)
returns table (bundle_identifier text,bundle_version text,title text,folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path='' as $$
  select s.bundle_identifier,s.bundle_version,s.title,s.folder_id,s.file_id,s.revision_id,s.byte_size,s.content_sha256
  from private_delivery.owner_ota_sessions t join private_delivery.owner_ota_sources s on s.grant_id=t.grant_id
  where not t.revoked and t.expires_at>now()
    and (case p_scope when 'manifest' then t.manifest_hash when 'download' then t.download_hash else null end)=p_token_hash;
$$;
revoke all on function public.tapli_owner_ota_source(uuid),public.tapli_owner_ota_create(uuid,text,text),public.tapli_owner_ota_resolve(text,text) from public,anon,authenticated;
grant execute on function public.tapli_owner_ota_source(uuid),public.tapli_owner_ota_create(uuid,text,text),public.tapli_owner_ota_resolve(text,text) to service_role;
