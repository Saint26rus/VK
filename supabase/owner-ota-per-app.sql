-- Additive migration. Preserve the existing RUTUBE-only pilot and its RPCs.
-- Other apps need a separate explicit owner grant AND a matching approved
-- immutable artifact. No catalog-wide grant, no inferred signature/rights.
begin;
create view private_delivery.owner_ota_app_sources with (security_invoker=false) as
select grant_id,user_id,slug,title,bundle_identifier,bundle_version,
  folder_id,file_id,revision_id,byte_size,content_sha256,expires_at
from private_delivery.owner_ota_sources
union all
select g.id,g.user_id,a.slug,a.name,d.catalog_bundle_identifier,
  d.catalog_bundle_version,g.folder_id,g.file_id,g.revision_id,
  g.byte_size,g.content_sha256,g.expires_at
from private_delivery.owner_ota_grants g
join private_delivery.drive_inventory d on d.app_id=g.app_id
join private_delivery.drive_audit au on au.app_id=g.app_id and au.content_sha256=g.content_sha256
join public.apps a on a.id=g.app_id
join auth.users u on u.id=g.user_id
where a.slug<>'rutube' and not a.is_available
  and g.folder_id=d.folder_id and g.file_id=d.file_id
  and g.byte_size=d.listed_byte_size and g.byte_size=au.byte_size
  and d.catalog_bundle_identifier=au.bundle_identifier
  and d.catalog_bundle_version=au.bundle_version
  and au.cms_signature_matches_code_directory is true
  and u.email_confirmed_at is not null and not u.is_anonymous
  and (u.banned_until is null or u.banned_until<=now())
  and g.expires_at>now()
  and exists (
    select 1 from private_delivery.approved_drive_files f
    where f.app_id=g.app_id and f.folder_id=g.folder_id and f.file_id=g.file_id
      and f.revision_id=g.revision_id and f.byte_size=g.byte_size
      and f.content_sha256=g.content_sha256
  );
revoke all on private_delivery.owner_ota_app_sources from public,anon,authenticated,service_role;
grant select on private_delivery.owner_ota_app_sources to service_role;
create function public.tapli_owner_ota_app_source(p_user_id uuid,p_slug text)
returns table (bundle_identifier text,bundle_version text,title text,folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path='' as $$
  select s.bundle_identifier,s.bundle_version,s.title,s.folder_id,s.file_id,s.revision_id,s.byte_size,s.content_sha256
  from private_delivery.owner_ota_app_sources s where s.user_id=p_user_id and s.slug=p_slug;
$$;
create function public.tapli_owner_ota_app_create(p_user_id uuid,p_slug text,p_manifest_hash text,p_download_hash text)
returns table (expires_at timestamptz)
language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_exp timestamptz; v_now timestamptz:=clock_timestamp();
begin
  if p_manifest_hash is null or p_download_hash is null or p_manifest_hash !~ '^[0-9a-f]{64}$' or p_download_hash !~ '^[0-9a-f]{64}$' or p_manifest_hash=p_download_hash then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select s.grant_id,least(s.expires_at,v_now+interval '15 minutes') into v_id,v_exp
    from private_delivery.owner_ota_app_sources s where s.user_id=p_user_id and s.slug=p_slug;
  if not found or v_exp<=clock_timestamp() then return; end if;
  update private_delivery.owner_ota_sessions set revoked=true where grant_id=v_id and not revoked;
  insert into private_delivery.owner_ota_sessions(grant_id,manifest_hash,download_hash,created_at,expires_at)
  values(v_id,p_manifest_hash,p_download_hash,v_now,v_exp);
  return query select v_exp;
end;
$$;
create function public.tapli_owner_ota_app_resolve(p_scope text,p_token_hash text)
returns table (slug text,bundle_identifier text,bundle_version text,title text,folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path='' as $$
  select s.slug,s.bundle_identifier,s.bundle_version,s.title,s.folder_id,s.file_id,s.revision_id,s.byte_size,s.content_sha256
  from private_delivery.owner_ota_sessions t join private_delivery.owner_ota_app_sources s on s.grant_id=t.grant_id
  where not t.revoked and t.expires_at>now()
    and (case p_scope when 'manifest' then t.manifest_hash when 'download' then t.download_hash else null end)=p_token_hash;
$$;
revoke all on function public.tapli_owner_ota_app_source(uuid,text),public.tapli_owner_ota_app_create(uuid,text,text,text),public.tapli_owner_ota_app_resolve(text,text) from public,anon,authenticated;
grant execute on function public.tapli_owner_ota_app_source(uuid,text),public.tapli_owner_ota_app_create(uuid,text,text,text),public.tapli_owner_ota_app_resolve(text,text) to service_role;
commit;
