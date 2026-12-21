-- Server-only trial approval, claim and retrieval. Closed until explicitly enabled.
-- The trusted caller MUST verify the current user and confirmed email via Auth.
-- No additional privileges on auth.users are granted to the service role.
create table private_delivery.trial_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  terms_version text not null check (char_length(terms_version) between 1 and 160)
);
insert into private_delivery.trial_settings (singleton, enabled, terms_version)
values (true, false, 'trial-pilot-v1');

create table private_delivery.distribution_approvals (
  artifact_id uuid primary key references private_delivery.artifacts(id) on delete restrict,
  rights_reference text not null check (char_length(rights_reference) between 8 and 1000),
  approved_at timestamptz not null default now(),
  valid_until timestamptz not null,
  revoked_at timestamptz,
  check (isfinite(approved_at) and isfinite(valid_until) and valid_until > approved_at),
  check (revoked_at is null or (isfinite(revoked_at) and revoked_at >= approved_at))
);
alter table private_delivery.trial_settings enable row level security;
alter table private_delivery.distribution_approvals enable row level security;
revoke all on private_delivery.trial_settings, private_delivery.distribution_approvals
  from public, anon, authenticated;
grant select on private_delivery.trial_settings, private_delivery.distribution_approvals to service_role;
-- PostgreSQL row locks require UPDATE on at least one column. The private
-- schema is not exposed via REST and the service role is trusted.
grant update (terms_version) on private_delivery.trial_settings to service_role;
grant update (rights_reference) on private_delivery.distribution_approvals to service_role;

-- Only an exact, rights-approved, verified object in a private bucket is eligible.
-- A recorded storage version is mandatory; hash verification at ingestion is also required.
create view private_delivery.approved_trial_files with (security_invoker = true) as
select f.id as artifact_id, f.app_id, f.storage_bucket, f.object_key,
       f.byte_size, f.content_sha256, f.bundle_identifier, f.bundle_version
from private_delivery.artifacts f
join private_delivery.distribution_approvals r on r.artifact_id = f.id
join storage.buckets b on b.id = f.storage_bucket and not b.public
join storage.objects obj on obj.bucket_id = f.storage_bucket
  and obj.name = f.object_key and obj.version = f.object_version
where f.status = 'ready' and f.revoked_at is null
  and f.storage_provider = 'supabase' and f.object_version is not null
  and strpos(f.object_key, f.content_sha256) > 0
  and obj.metadata->>'size' = f.byte_size::text
  and f.signature_verified_at <= now() and f.installation_verified_at <= now()
  and f.signing_valid_until > now()
  and r.approved_at <= now() and r.valid_until > now() and r.revoked_at is null;
revoke all on private_delivery.approved_trial_files from public, anon, authenticated;
grant select on private_delivery.approved_trial_files to service_role;

create function public.tapli_trial_catalog(p_user_id uuid)
returns table (app_id uuid, name text, terms_version text)
language sql security invoker set search_path = '' as $$
  select distinct a.id, a.name, s.terms_version
  from private_delivery.trial_settings s
  join public.apps a on a.trial_eligible and a.is_published and a.is_available and not a.is_demo
  join private_delivery.approved_trial_files f on f.app_id = a.id
  join public.installation_guides g on g.id = a.active_guide_id and g.app_id = a.id
  join public.profiles p on p.user_id = p_user_id
  where s.enabled and a.installation_verified_at <= now()
    and g.published_at <= now() and g.access_minutes is not null
    and not exists (select 1 from public.trial_claims c where c.user_id = p_user_id)
    and not exists (select 1 from public.orders o where o.user_id = p_user_id and o.paid_at is not null)
  order by a.name, a.id;
$$;

create function public.tapli_claim_trial(p_user_id uuid, p_app_id uuid, p_terms_version text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_item uuid;
  v_existing_app uuid;
  v_artifact uuid;
  v_order uuid;
  v_terms text;
begin
  select s.terms_version into v_terms from private_delivery.trial_settings s
    where s.singleton and s.enabled for share;
  if not found or p_terms_version is distinct from v_terms then
    raise exception 'TRIAL_UNAVAILABLE';
  end if;
  perform 1 from public.profiles p where p.user_id = p_user_id for update;
  if not found then raise exception 'TRIAL_UNAVAILABLE'; end if;

  select c.order_item_id, c.app_id into v_item, v_existing_app
    from public.trial_claims c where c.user_id = p_user_id;
  if found then
    if v_existing_app = p_app_id then return v_item; end if;
    raise exception 'TRIAL_ALREADY_CLAIMED';
  end if;

  select f.artifact_id into v_artifact
    from private_delivery.approved_trial_files f
    where f.app_id = p_app_id order by f.artifact_id limit 1;
  if not found then raise exception 'TRIAL_UNAVAILABLE'; end if;
  -- Lock approval and artifact while committing the claim and immutable binding.
  perform 1 from private_delivery.distribution_approvals r
    join private_delivery.artifacts f on f.id = r.artifact_id
    where r.artifact_id = v_artifact for share of r, f;
  if not exists (select 1 from private_delivery.approved_trial_files f where f.artifact_id = v_artifact)
    then raise exception 'TRIAL_UNAVAILABLE'; end if;

  v_order := public.claim_first_app_trial(p_user_id, p_app_id, v_terms,
    'first-app-trial:' || p_app_id::text);
  select c.order_item_id into strict v_item from public.trial_claims c
    where c.user_id = p_user_id and c.order_id = v_order;
  insert into private_delivery.entitlement_artifacts (order_item_id, user_id, artifact_id)
    values (v_item, p_user_id, v_artifact);
  return v_item;
end;
$$;

create function public.tapli_trial_file(p_user_id uuid, p_order_item_id uuid)
returns table (storage_bucket text, object_key text, byte_size bigint)
language sql security invoker set search_path = '' as $$
  select f.storage_bucket, f.object_key, f.byte_size
  from private_delivery.trial_settings s
  join public.trial_claims c on c.user_id = p_user_id and c.order_item_id = p_order_item_id
  join private_delivery.entitlement_artifacts b on b.order_item_id = c.order_item_id and b.user_id = c.user_id
  join private_delivery.approved_trial_files f on f.artifact_id = b.artifact_id
  cross join lateral private_delivery.current_entitlement(b.user_id,b.order_item_id,b.artifact_id) e
  where s.enabled;
$$;

revoke all on function public.tapli_trial_catalog(uuid),
  public.tapli_claim_trial(uuid,uuid,text), public.tapli_trial_file(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.tapli_trial_catalog(uuid),
  public.tapli_claim_trial(uuid,uuid,text), public.tapli_trial_file(uuid,uuid) to service_role;
