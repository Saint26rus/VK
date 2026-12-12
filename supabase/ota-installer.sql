-- Server-only OTA session adapter. Run only after trial-drive.sql.
-- All reads re-check current entitlement AND distribution approval.
create function public.tapli_ota_create(p_user_id uuid, p_order_item_id uuid,
  p_manifest_hash text, p_download_hash text)
returns table (expires_at timestamptz)
language plpgsql security invoker set search_path = '' as $$
declare
  v_artifact uuid;
  v_expires timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if p_manifest_hash !~ '^[0-9a-f]{64}$' or p_download_hash !~ '^[0-9a-f]{64}$'
    or p_manifest_hash = p_download_hash then return; end if;
  perform 1 from public.profiles p where p.user_id=p_user_id for update;
  if not found then return; end if;
  select b.artifact_id, least(v_now + interval '15 minutes', e.access_expires_at,
      e.signing_valid_until)
    into v_artifact,v_expires
  from private_delivery.entitlement_artifacts b
  join private_delivery.approved_drive_files f on f.artifact_id=b.artifact_id
  join public.trial_claims c on c.user_id=b.user_id and c.order_item_id=b.order_item_id
  cross join lateral private_delivery.current_entitlement(b.user_id,b.order_item_id,b.artifact_id) e
  where b.user_id=p_user_id and b.order_item_id=p_order_item_id
    and exists (select 1 from private_delivery.trial_settings s where s.enabled);
  if not found or v_expires <= clock_timestamp() then return; end if;
  -- Bound the number of active bearer sessions to one per account/item.
  update private_delivery.install_sessions s set revoked_at=clock_timestamp(),revocation_reason='replaced'
    where s.user_id=p_user_id and s.order_item_id=p_order_item_id and s.revoked_at is null
      and s.expires_at>clock_timestamp();
  insert into private_delivery.install_sessions(user_id,order_item_id,artifact_id,key_version,
    manifest_token_hash,download_token_hash,issued_at,expires_at)
  values (p_user_id,p_order_item_id,v_artifact,'ota-v1',p_manifest_hash,p_download_hash,v_now,v_expires);
  return query select v_expires;
end;
$$;

create function public.tapli_ota_resolve(p_scope text,p_token_hash text)
returns table (bundle_identifier text,bundle_version text,title text,
  folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path = '' as $$
  select a.bundle_identifier,a.bundle_version,app.name,f.folder_id,f.file_id,
      f.revision_id,f.byte_size,f.content_sha256
  from private_delivery.install_sessions s
  cross join lateral private_delivery.authorized_session(s.id,p_scope,p_token_hash) e
  join private_delivery.approved_drive_files f on f.artifact_id=e.artifact_id
  join private_delivery.artifacts a on a.id=f.artifact_id
  join public.apps app on app.id=a.app_id
  join public.trial_claims c on c.user_id=e.user_id and c.order_item_id=e.order_item_id
  where s.key_version='ota-v1'
    and (case p_scope when 'manifest' then s.manifest_token_hash
      when 'download' then s.download_token_hash else null end)=p_token_hash
    and exists (select 1 from private_delivery.trial_settings t where t.enabled);
$$;
revoke all on function public.tapli_ota_create(uuid,uuid,text,text),
  public.tapli_ota_resolve(text,text) from public,anon,authenticated;
grant execute on function public.tapli_ota_create(uuid,uuid,text,text),
  public.tapli_ota_resolve(text,text) to service_role;
