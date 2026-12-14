-- Drive is a separate, fail-closed source. Existing storage and claims are preserved.
alter table private_delivery.artifacts drop constraint artifacts_storage_provider_check;
alter table private_delivery.artifacts add constraint artifacts_storage_provider_check
  check (storage_provider in ('supabase','s3','google_drive'));
alter table private_delivery.artifacts add constraint drive_artifact_locator_check
  check (storage_provider <> 'google_drive' or (
    storage_bucket ~ '^[A-Za-z0-9_-]{10,200}$' and
    object_key ~ '^[A-Za-z0-9_-]{10,200}$' and
    object_version is not null and object_version ~ '^[A-Za-z0-9_-]{1,200}$'
  ));

-- storage_bucket = approved folder ID, object_key = file ID,
-- object_version = exact retained binary revision ID (not the mutable head).
create view private_delivery.approved_drive_files with (security_invoker = true) as
select f.id as artifact_id, f.app_id, f.storage_bucket as folder_id,
       f.object_key as file_id, f.object_version as revision_id,
       f.byte_size, f.content_sha256
from private_delivery.artifacts f
join private_delivery.distribution_approvals r on r.artifact_id = f.id
where f.storage_provider = 'google_drive' and f.status = 'ready'
  and f.revoked_at is null and f.object_version is not null
  and f.signature_verified_at <= now() and f.installation_verified_at <= now()
  and f.signing_valid_until > now()
  and r.approved_at <= now() and r.valid_until > now() and r.revoked_at is null;
revoke all on private_delivery.approved_drive_files from public, anon, authenticated;
grant select on private_delivery.approved_drive_files to service_role;

-- Internal source metadata must never be returned to the buyer.
create function public.tapli_drive_candidates(p_user_id uuid)
returns table (app_id uuid, name text, terms_version text, artifact_id uuid,
  folder_id text, file_id text, revision_id text, byte_size bigint, content_sha256 text)
language sql security invoker set search_path = '' as $$
  select a.id,a.name,s.terms_version,f.artifact_id,f.folder_id,f.file_id,
    f.revision_id,f.byte_size,f.content_sha256
  from private_delivery.trial_settings s
  join public.apps a on a.trial_eligible and a.is_published and a.is_available and not a.is_demo
  join private_delivery.approved_drive_files f on f.app_id=a.id
  join public.installation_guides g on g.id=a.active_guide_id and g.app_id=a.id
  join public.profiles p on p.user_id=p_user_id
  where s.enabled and a.installation_verified_at <= now()
    and g.published_at <= now() and g.access_minutes is not null
    and not exists (select 1 from public.trial_claims c where c.user_id=p_user_id)
    and not exists (select 1 from public.orders o where o.user_id=p_user_id and o.paid_at is not null)
  order by a.name,a.id,f.artifact_id limit 50;
$$;

-- Caller checks the exact pinned revision using Drive before this transaction.
create function public.tapli_claim_drive_trial(p_user_id uuid,p_app_id uuid,
  p_terms_version text,p_artifact_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_item uuid;
  v_existing_app uuid;
  v_order uuid;
  v_terms text;
begin
  select s.terms_version into v_terms from private_delivery.trial_settings s
    where s.singleton and s.enabled for share;
  if not found or p_terms_version is distinct from v_terms then
    raise exception 'TRIAL_UNAVAILABLE';
  end if;
  perform 1 from public.profiles p where p.user_id=p_user_id for update;
  if not found then raise exception 'TRIAL_UNAVAILABLE'; end if;
  select c.order_item_id,c.app_id into v_item,v_existing_app
    from public.trial_claims c where c.user_id=p_user_id;
  if found then
    if v_existing_app=p_app_id then return v_item; end if;
    raise exception 'TRIAL_ALREADY_CLAIMED';
  end if;
  perform 1 from private_delivery.distribution_approvals r
    join private_delivery.artifacts f on f.id=r.artifact_id
    where r.artifact_id=p_artifact_id and f.app_id=p_app_id for share of r,f;
  if not exists (select 1 from private_delivery.approved_drive_files f
    where f.artifact_id=p_artifact_id and f.app_id=p_app_id)
    then raise exception 'TRIAL_UNAVAILABLE'; end if;
  v_order := public.claim_first_app_trial(p_user_id,p_app_id,v_terms,
    'first-app-trial:' || p_app_id::text);
  select c.order_item_id into strict v_item from public.trial_claims c
    where c.user_id=p_user_id and c.order_id=v_order;
  insert into private_delivery.entitlement_artifacts(order_item_id,user_id,artifact_id)
    values (v_item,p_user_id,p_artifact_id);
  return v_item;
end;
$$;

create function public.tapli_drive_file(p_user_id uuid,p_order_item_id uuid)
returns table (folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text)
language sql security invoker set search_path = '' as $$
  select f.folder_id,f.file_id,f.revision_id,f.byte_size,f.content_sha256
  from private_delivery.trial_settings s
  join public.trial_claims c on c.user_id=p_user_id and c.order_item_id=p_order_item_id
  join private_delivery.entitlement_artifacts b on b.order_item_id=c.order_item_id and b.user_id=c.user_id
  join private_delivery.approved_drive_files f on f.artifact_id=b.artifact_id
  cross join lateral private_delivery.current_entitlement(b.user_id,b.order_item_id,b.artifact_id) e
  where s.enabled;
$$;
revoke all on function public.tapli_drive_candidates(uuid),
  public.tapli_claim_drive_trial(uuid,uuid,text,uuid),public.tapli_drive_file(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.tapli_drive_candidates(uuid),
  public.tapli_claim_drive_trial(uuid,uuid,text,uuid),public.tapli_drive_file(uuid,uuid)
  to service_role;
