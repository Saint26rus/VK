-- OPTIONAL REFERENCE EXTENSION ONLY. Apply after the reviewed base schema.sql
-- in an isolated test database first. Not a migration; not applied to Supabase.
-- Does not publish files, configure a bucket, expose a REST schema or issue tokens.
begin;

create schema private_delivery;
revoke all on schema private_delivery from public, anon, authenticated;
grant usage on schema private_delivery to service_role;

create table private_delivery.artifacts (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete restrict,
  bundle_identifier text not null check (char_length(bundle_identifier) between 3 and 255),
  short_version text not null check (char_length(short_version) between 1 and 120),
  bundle_version text not null check (char_length(bundle_version) between 1 and 120),
  storage_provider text not null check (storage_provider in ('supabase', 's3')),
  storage_bucket text not null check (char_length(storage_bucket) between 1 and 255),
  object_key text not null check (char_length(object_key) between 1 and 1024
    and object_key !~ '(^|/)[.][.](/|$)' and object_key !~ E'[\r\n]'
    and object_key !~ '^[a-zA-Z]+://'),
  object_version text check (object_version is null or char_length(object_version) between 1 and 1024),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint not null check (byte_size between 1 and 9007199254740991),
  status text not null default 'draft' check (status in ('draft', 'ready', 'revoked')),
  signature_verified_at timestamptz,
  installation_verified_at timestamptz,
  signing_valid_until timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revocation_reason text check (revocation_reason is null or revocation_reason in
    ('operator', 'file_removed', 'signature_expired', 'security')),
  check (isfinite(created_at)
    and (signature_verified_at is null or isfinite(signature_verified_at))
    and (installation_verified_at is null or isfinite(installation_verified_at))
    and (signing_valid_until is null or isfinite(signing_valid_until))
    and (revoked_at is null or isfinite(revoked_at))),
  check (status <> 'ready' or (signature_verified_at is not null
    and installation_verified_at is not null and signing_valid_until is not null
    and signing_valid_until > signature_verified_at and signing_valid_until > installation_verified_at
    and (object_version is not null or strpos(object_key, content_sha256) > 0))),
  check ((status = 'revoked') = (revoked_at is not null))
);
create index artifacts_app on private_delivery.artifacts(app_id);

-- Pin a build once for an order item. Changing the catalog's latest version must
-- not silently change the file delivered to an already fulfilled order.
create table private_delivery.entitlement_artifacts (
  order_item_id uuid primary key references public.order_items(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  artifact_id uuid not null references private_delivery.artifacts(id) on delete restrict,
  bound_at timestamptz not null default now(),
  unique (order_item_id, user_id, artifact_id)
);
create index entitlement_artifacts_user on private_delivery.entitlement_artifacts(user_id);
create index entitlement_artifacts_artifact on private_delivery.entitlement_artifacts(artifact_id);

create table private_delivery.install_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_item_id uuid not null,
  artifact_id uuid not null,
  key_version text not null check (key_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
  manifest_token_hash text not null unique check (manifest_token_hash ~ '^[0-9a-f]{64}$'),
  download_token_hash text not null unique check (download_token_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revocation_reason text check (revocation_reason is null or revocation_reason in
    ('operator', 'logout', 'refund', 'artifact_revoked', 'replaced', 'security')),
  foreign key (order_item_id, user_id, artifact_id)
    references private_delivery.entitlement_artifacts(order_item_id, user_id, artifact_id) on delete restrict,
  check (manifest_token_hash <> download_token_hash),
  check (isfinite(issued_at) and isfinite(expires_at)
    and (revoked_at is null or isfinite(revoked_at))),
  check (expires_at > issued_at and expires_at <= issued_at + interval '30 minutes'),
  check (revoked_at is null or revoked_at >= issued_at)
);
create index sessions_user_item on private_delivery.install_sessions(user_id, order_item_id, issued_at desc);
create index sessions_artifact on private_delivery.install_sessions(artifact_id);

-- Redacted structured audit only. Never persist full URL/query, bearer tokens,
-- Authorization headers, raw IP/UA or storage credentials in this table.
create table private_delivery.access_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references private_delivery.install_sessions(id) on delete restrict,
  occurred_at timestamptz not null default now(),
  scope text not null check (scope in ('manifest', 'download')),
  method text not null check (method in ('GET', 'HEAD')),
  outcome text not null check (outcome in ('allowed', 'denied', 'expired', 'revoked', 'invalid_range', 'error')),
  http_status integer not null check (http_status between 100 and 599),
  range_start bigint check (range_start is null or range_start >= 0),
  range_end bigint check (range_end is null or range_end >= 0),
  bytes_sent bigint not null default 0 check (bytes_sent >= 0),
  check (range_start is null or range_end is null or range_end >= range_start)
);
create index access_events_session_time on private_delivery.access_events(session_id, occurred_at desc);

-- Trusted-server helper: current authorization, NOT a lasting proof of access.
-- Invoke again for every manifest/IPA HEAD, GET, Range and retry.
create function private_delivery.current_entitlement(
  p_user_id uuid, p_order_item_id uuid, p_artifact_id uuid
) returns table (access_expires_at timestamptz, signing_valid_until timestamptz)
language sql security invoker set search_path = '' as $$
  select a.expires_at, f.signing_valid_until
  from public.order_items i
  join public.orders o on o.id = i.order_id
  join public.apps app on app.id = i.app_id and not app.is_demo
  join public.installation_access a on a.order_item_id = i.id
  join private_delivery.artifacts f on f.id = p_artifact_id and f.app_id = i.app_id
  where i.id = p_order_item_id and o.user_id = p_user_id
    and i.fulfillment_status = 'available' and a.status = 'active'
    and isfinite(a.issued_at) and isfinite(a.expires_at)
    and a.issued_at <= clock_timestamp() and a.expires_at > clock_timestamp()
    and f.status = 'ready' and f.signature_verified_at <= clock_timestamp()
    and f.installation_verified_at <= clock_timestamp() and f.signing_valid_until > clock_timestamp()
    and (
      (o.kind = 'purchase' and o.status in ('paid', 'partially_refunded')
        and isfinite(o.paid_at) and o.paid_at <= clock_timestamp())
      or (o.kind = 'trial' and o.status = 'fulfilled' and exists (
        select 1 from public.trial_claims c where c.order_id = o.id and c.user_id = o.user_id
          and c.order_item_id = i.id and c.app_id = i.app_id
      ))
    );
$$;
revoke all on function private_delivery.current_entitlement(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private_delivery.current_entitlement(uuid, uuid, uuid) to service_role;

create function private_delivery.protect_artifact_identity() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if row(new.id, new.app_id, new.bundle_identifier, new.short_version, new.bundle_version,
    new.storage_provider, new.storage_bucket, new.object_key, new.object_version, new.content_sha256,
    new.byte_size, new.created_at) is distinct from
    row(old.id, old.app_id, old.bundle_identifier, old.short_version, old.bundle_version,
    old.storage_provider, old.storage_bucket, old.object_key, old.object_version, old.content_sha256,
    old.byte_size, old.created_at) then
    raise exception 'ARTIFACT_IDENTITY_IMMUTABLE';
  end if;
  if old.status in ('ready', 'revoked') and row(new.signature_verified_at, new.installation_verified_at,
    new.signing_valid_until) is distinct from row(old.signature_verified_at, old.installation_verified_at,
    old.signing_valid_until) then raise exception 'ARTIFACT_VERIFICATION_IMMUTABLE'; end if;
  if old.status = 'ready' and new.status = 'draft' then
    raise exception 'ARTIFACT_STATUS_TRANSITION_INVALID';
  end if;
  if old.revoked_at is not null and (new.status <> 'revoked' or new.revoked_at is distinct from old.revoked_at) then
    raise exception 'ARTIFACT_REVOCATION_IMMUTABLE';
  end if;
  return new;
end;
$$;
revoke all on function private_delivery.protect_artifact_identity() from public, anon, authenticated;
create trigger protect_artifact before update on private_delivery.artifacts
  for each row execute function private_delivery.protect_artifact_identity();

create function private_delivery.validate_artifact_binding() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then raise exception 'ENTITLEMENT_ARTIFACT_BINDING_IMMUTABLE'; end if;
  if not exists (select 1 from private_delivery.current_entitlement(new.user_id, new.order_item_id, new.artifact_id)) then
    raise exception 'DELIVERY_ENTITLEMENT_OR_ARTIFACT_NOT_READY';
  end if;
  return new;
end;
$$;
revoke all on function private_delivery.validate_artifact_binding() from public, anon, authenticated;
create trigger validate_artifact_binding before insert or update on private_delivery.entitlement_artifacts
  for each row execute function private_delivery.validate_artifact_binding();

create function private_delivery.validate_install_session() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_access_expires timestamptz;
  v_signing_expires timestamptz;
begin
  if tg_op = 'UPDATE' then
    if row(new.id, new.user_id, new.order_item_id, new.artifact_id, new.key_version,
      new.manifest_token_hash, new.download_token_hash, new.issued_at, new.expires_at) is distinct from
      row(old.id, old.user_id, old.order_item_id, old.artifact_id, old.key_version,
      old.manifest_token_hash, old.download_token_hash, old.issued_at, old.expires_at) then
      raise exception 'INSTALL_SESSION_IDENTITY_IMMUTABLE';
    end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
      raise exception 'INSTALL_SESSION_REVOCATION_IMMUTABLE';
    end if;
    return new;
  end if;
  select e.access_expires_at, e.signing_valid_until into v_access_expires, v_signing_expires
    from private_delivery.current_entitlement(new.user_id, new.order_item_id, new.artifact_id) e;
  if not found then raise exception 'DELIVERY_ENTITLEMENT_OR_ARTIFACT_NOT_READY'; end if;
  if new.issued_at > clock_timestamp() or new.expires_at > v_access_expires
    or new.expires_at > v_signing_expires or new.expires_at <= clock_timestamp() then
    raise exception 'INSTALL_SESSION_LIFETIME_INVALID';
  end if;
  return new;
end;
$$;
revoke all on function private_delivery.validate_install_session() from public, anon, authenticated;
create trigger validate_install_session before insert or update on private_delivery.install_sessions
  for each row execute function private_delivery.validate_install_session();

-- Optional direct-Postgres adapter primitive for EVERY installer request.
-- Input is a scope-separated hash, never the raw bearer. This does not consume
-- the ticket: HEAD, Range, retries and later manifest reads remain possible.
create function private_delivery.authorized_session(
  p_session_id uuid, p_scope text, p_token_hash text
) returns table (session_id uuid, user_id uuid, order_item_id uuid, artifact_id uuid,
  key_version text, expires_at timestamptz)
language sql security invoker set search_path = '' as $$
  select s.id, s.user_id, s.order_item_id, s.artifact_id, s.key_version, s.expires_at
  from private_delivery.install_sessions s
  join private_delivery.entitlement_artifacts b
    on b.order_item_id = s.order_item_id and b.user_id = s.user_id and b.artifact_id = s.artifact_id
  cross join lateral private_delivery.current_entitlement(s.user_id, s.order_item_id, s.artifact_id) e
  where s.id = p_session_id and s.revoked_at is null and s.issued_at <= clock_timestamp()
    and s.expires_at > clock_timestamp() and s.expires_at <= e.access_expires_at
    and s.expires_at <= e.signing_valid_until and p_token_hash ~ '^[0-9a-f]{64}$'
    and (case p_scope when 'manifest' then s.manifest_token_hash
      when 'download' then s.download_token_hash else null end) = p_token_hash;
$$;
revoke all on function private_delivery.authorized_session(uuid, text, text) from public, anon, authenticated;
grant execute on function private_delivery.authorized_session(uuid, text, text) to service_role;

alter table private_delivery.artifacts enable row level security;
alter table private_delivery.entitlement_artifacts enable row level security;
alter table private_delivery.install_sessions enable row level security;
alter table private_delivery.access_events enable row level security;
revoke all on all tables in schema private_delivery from public, anon, authenticated;
grant select, insert, update on private_delivery.artifacts, private_delivery.install_sessions to service_role;
grant select, insert on private_delivery.entitlement_artifacts, private_delivery.access_events to service_role;
-- No client policies. The trusted service role bypasses RLS; it is never used in
-- a browser. Keep this schema out of Supabase's exposed Data API schemas.
commit;
