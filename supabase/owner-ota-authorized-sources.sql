-- Closed owner installation only. No customer entitlement, public publication,
-- distribution approval or signature-verification record is created here.
begin;

create table private_delivery.owner_ota_source_snapshots (
  app_id uuid not null references private_delivery.drive_inventory(app_id) on delete restrict,
  content_sha256 text not null check (content_sha256 ~ '^[a-f0-9]{64}$'),
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  file_id text not null check (file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  revision_id text not null check (revision_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  byte_size bigint not null check (byte_size between 1 and 9007199254740991),
  bundle_identifier text not null check (
    char_length(bundle_identifier) <= 255 and
    bundle_identifier ~ '^[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$'
  ),
  bundle_version text not null check (
    char_length(bundle_version) between 1 and 64 and
    bundle_version = btrim(bundle_version) and bundle_version !~ '[[:cntrl:]]'
  ),
  provider_checked_at timestamptz check (
    provider_checked_at is null or isfinite(provider_checked_at)
  ),
  evidence_kind text not null check (
    evidence_kind in ('binary_audit', 'metadata_report', 'legacy_grant')
  ),
  created_at timestamptz not null default now() check (isfinite(created_at)),
  primary key (app_id, content_sha256)
);
comment on table private_delivery.owner_ota_source_snapshots is
  'Immutable private file identities for explicitly authorized owner installation. Provider metadata checks and source evidence do not certify code signatures or public distribution.';
alter table private_delivery.owner_ota_source_snapshots enable row level security;
revoke all on private_delivery.owner_ota_source_snapshots from public, anon, authenticated, service_role;
grant select on private_delivery.owner_ota_source_snapshots to service_role;

create function private_delivery.protect_owner_ota_source_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.app_id, new.content_sha256, new.folder_id, new.file_id,
         new.revision_id, new.byte_size, new.bundle_identifier,
         new.bundle_version, new.created_at)
     is distinct from
     row(old.app_id, old.content_sha256, old.folder_id, old.file_id,
         old.revision_id, old.byte_size, old.bundle_identifier,
         old.bundle_version, old.created_at) then
    raise exception 'OWNER_SOURCE_IDENTITY_IMMUTABLE';
  end if;
  return new;
end;
$$;
revoke all on function private_delivery.protect_owner_ota_source_identity()
  from public, anon, authenticated, service_role;
create trigger protect_owner_ota_source_identity
before update on private_delivery.owner_ota_source_snapshots
for each row execute function private_delivery.protect_owner_ota_source_identity();

-- Preserve the existing RUTUBE grant and its source view without claiming a
-- fresh provider check. New grants are registered separately after preflight.
insert into private_delivery.owner_ota_source_snapshots
  (app_id, content_sha256, folder_id, file_id, revision_id, byte_size,
   bundle_identifier, bundle_version, provider_checked_at, evidence_kind)
select g.app_id, g.content_sha256, g.folder_id, g.file_id, g.revision_id,
       g.byte_size, d.catalog_bundle_identifier, d.catalog_bundle_version,
       null, 'legacy_grant'
from private_delivery.owner_ota_grants g
join private_delivery.drive_inventory d on d.app_id = g.app_id
join private_delivery.drive_audit au
  on au.app_id = g.app_id and au.content_sha256 = g.content_sha256
join public.apps a on a.id = g.app_id
where a.slug = 'rutube'
  and g.folder_id = d.folder_id and g.file_id = d.file_id
  and g.byte_size = d.listed_byte_size and g.byte_size = au.byte_size
  and d.catalog_bundle_identifier = au.bundle_identifier
  and d.catalog_bundle_version = au.bundle_version
on conflict (app_id, content_sha256) do nothing;

-- Replace only the old audit FK. A metadata report must not be relabelled as
-- a binary audit merely to register an owner's known file identity.
do $$
declare v_name text;
begin
  for v_name in
    select c.conname from pg_catalog.pg_constraint c
    where c.conrelid = 'private_delivery.owner_ota_grants'::regclass
      and c.confrelid = 'private_delivery.drive_audit'::regclass
      and c.contype = 'f'
  loop
    execute pg_catalog.format(
      'alter table private_delivery.owner_ota_grants drop constraint %I', v_name
    );
  end loop;
end;
$$;
alter table private_delivery.owner_ota_grants
  add constraint owner_ota_grants_source_snapshot_fk
  foreign key (app_id, content_sha256)
  references private_delivery.owner_ota_source_snapshots(app_id, content_sha256)
  on delete restrict;

alter table private_delivery.owner_ota_grants
  add column owner_authorized_at timestamptz,
  add column owner_authorization_reference text,
  add constraint owner_ota_authorization_evidence_check check (
    (owner_authorized_at is null and owner_authorization_reference is null)
    or (owner_authorized_at is not null and isfinite(owner_authorized_at)
      and owner_authorization_reference is not null
      and char_length(btrim(owner_authorization_reference)) between 1 and 1000)
  );

create function private_delivery.protect_owner_ota_grant_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.id, new.user_id, new.app_id, new.folder_id, new.file_id,
         new.revision_id, new.byte_size, new.content_sha256)
     is distinct from
     row(old.id, old.user_id, old.app_id, old.folder_id, old.file_id,
         old.revision_id, old.byte_size, old.content_sha256) then
    raise exception 'OWNER_GRANT_IDENTITY_IMMUTABLE';
  end if;
  return new;
end;
$$;
revoke all on function private_delivery.protect_owner_ota_grant_identity()
  from public, anon, authenticated, service_role;
create trigger protect_owner_ota_grant_identity
before update on private_delivery.owner_ota_grants
for each row execute function private_delivery.protect_owner_ota_grant_identity();

-- The legacy RUTUBE branch remains exactly as before. Other owner files use
-- explicit personal authorization and genuine file evidence, without changing
-- the independent customer/public-distribution gates.
create or replace view private_delivery.owner_ota_app_sources
with (security_invoker = false) as
select grant_id, user_id, slug, title, bundle_identifier, bundle_version,
       folder_id, file_id, revision_id, byte_size, content_sha256, expires_at
from private_delivery.owner_ota_sources
union all
select g.id, g.user_id, a.slug, a.name, s.bundle_identifier, s.bundle_version,
       s.folder_id, s.file_id, s.revision_id, s.byte_size,
       s.content_sha256, g.expires_at
from private_delivery.owner_ota_grants g
join private_delivery.owner_ota_source_snapshots s
  on s.app_id = g.app_id and s.content_sha256 = g.content_sha256
join private_delivery.drive_inventory d on d.app_id = g.app_id
join public.apps a on a.id = g.app_id
join auth.users u on u.id = g.user_id
where a.slug <> 'rutube' and not a.is_available
  and g.folder_id = s.folder_id and g.file_id = s.file_id
  and g.revision_id = s.revision_id and g.byte_size = s.byte_size
  and s.folder_id = d.folder_id and s.file_id = d.file_id
  and s.byte_size = d.listed_byte_size
  and s.bundle_identifier = d.catalog_bundle_identifier
  and s.bundle_version = d.catalog_bundle_version
  and s.provider_checked_at is not null and s.provider_checked_at <= now()
  and g.owner_authorized_at is not null and g.owner_authorized_at <= now()
  and char_length(btrim(g.owner_authorization_reference)) > 0
  and u.email_confirmed_at is not null and not u.is_anonymous
  and (u.banned_until is null or u.banned_until <= now())
  and g.expires_at > now()
  and exists (
    select 1 from private_delivery.owner_install_review_reports r
    where r.owner_user_id = g.user_id and r.app_id = g.app_id
      and r.catalog_file_id = s.file_id and r.catalog_byte_size = s.byte_size
      and r.catalog_bundle_identifier = s.bundle_identifier
      and r.catalog_bundle_version = s.bundle_version
      and r.reported_result = 'passed' and r.provenance = 'owner_self_report'
      and r.recorded_at <= now()
  )
  and (
    (s.evidence_kind = 'binary_audit' and exists (
      select 1 from private_delivery.drive_audit au
      where au.app_id = s.app_id and au.content_sha256 = s.content_sha256
        and au.byte_size = s.byte_size
        and au.bundle_identifier = s.bundle_identifier
        and au.bundle_version = s.bundle_version
    ))
    or (s.evidence_kind = 'metadata_report' and exists (
      select 1 from private_delivery.ipa_metadata_review_reports mr
      where mr.app_id = s.app_id and mr.file_id = s.file_id
        and mr.content_sha256 = s.content_sha256 and mr.byte_size = s.byte_size
        and mr.bundle_identifier = s.bundle_identifier
        and mr.bundle_version = s.bundle_version
        and mr.report_metadata_matches is true and mr.recorded_at <= now()
    ))
  );
revoke all on private_delivery.owner_ota_app_sources
  from public, anon, authenticated, service_role;
grant select on private_delivery.owner_ota_app_sources to service_role;

commit;
