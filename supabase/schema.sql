-- REFERENCE SCHEMA ONLY: not applied to any Supabase project.
-- Convert this reviewed file into a CLI-generated migration before deployment.
-- Requires Supabase Auth and Postgres 15+. No products or prices are seeded.
begin;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null default '' check (char_length(display_name) <= 120),
  created_at timestamptz not null default now()
);

create table public.apps (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('finance', 'social', 'services', 'music', 'other')),
  summary text not null default '',
  description text not null default '',
  icon_key text not null,
  compatibility_summary text not null default '',
  installation_summary text not null default '',
  price_minor bigint not null check (price_minor >= 0),
  currency text not null default 'RUB' check (currency ~ '^[A-Z]{3}$'),
  is_demo boolean not null default true,
  is_published boolean not null default false,
  is_available boolean not null default false,
  trial_eligible boolean not null default false,
  -- Set only after the actual installation method/build has been verified.
  installation_verified_at timestamptz,
  active_guide_id uuid,
  created_at timestamptz not null default now(),
  check (not is_available or (is_published and not is_demo and active_guide_id is not null))
);

-- Detailed instructions are protected. Their summary belongs in apps and is
-- visible before payment. Never store passwords, Apple IDs or shared secrets here.
create table public.installation_guides (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete restrict,
  version integer not null check (version > 0),
  title text not null check (char_length(title) between 1 and 160),
  method_name text not null default '',
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  access_minutes integer check (access_minutes between 1 and 525600),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (app_id, version),
  unique (id, app_id),
  check (jsonb_array_length(steps) <= 50),
  check (published_at is null or (
    char_length(method_name) > 0 and jsonb_array_length(steps) > 0 and access_minutes is not null
  ))
);

alter table public.apps add constraint apps_active_guide_matches_app
  foreign key (active_guide_id, id) references public.installation_guides(id, app_id)
  on delete restrict;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 160),
  kind text not null default 'purchase' check (kind in ('purchase', 'trial')),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'cancelled', 'partially_refunded', 'refunded', 'fulfilled')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  total_minor bigint not null check (total_minor >= 0),
  terms_version text not null check (char_length(terms_version) > 0),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (user_id, idempotency_key),
  unique (id, kind),
  unique (id, user_id, kind, total_minor),
  check (
    (kind = 'trial' and total_minor = 0 and paid_at is null and status in ('fulfilled', 'cancelled'))
    or (kind = 'purchase' and status <> 'fulfilled'
      and ((status in ('paid', 'partially_refunded', 'refunded')) = (paid_at is not null)))
  )
);
create index orders_user_created on public.orders(user_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_kind text not null default 'purchase' check (order_kind in ('purchase', 'trial')),
  app_id uuid not null references public.apps(id) on delete restrict,
  guide_id uuid not null,
  app_name text not null,
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  compatibility_snapshot text not null,
  installation_summary_snapshot text not null,
  access_minutes integer not null check (access_minutes between 1 and 525600),
  fulfillment_status text not null default 'pending'
    check (fulfillment_status in ('pending', 'available', 'unavailable', 'refunded')),
  unique (order_id, app_id),
  unique (id, order_id, app_id),
  foreign key (order_id, order_kind) references public.orders(id, kind) on delete restrict,
  check (order_kind <> 'trial' or unit_price_minor = 0),
  foreign key (guide_id, app_id) references public.installation_guides(id, app_id)
    on delete restrict
);
create index order_items_app on public.order_items(app_id);
create index order_items_guide on public.order_items(guide_id);
create unique index trial_order_one_item on public.order_items(order_id) where order_kind = 'trial';

-- One lifetime first-app trial per account. Keep the claim after cancellation or
-- expiry: neither action automatically restores the trial allowance.
create table public.trial_claims (
  user_id uuid not null references auth.users(id) on delete restrict,
  campaign text not null default 'first-app-trial' check (campaign = 'first-app-trial'),
  order_id uuid not null unique,
  order_kind text not null default 'trial' check (order_kind = 'trial'),
  order_total_minor bigint not null default 0 check (order_total_minor = 0),
  order_item_id uuid not null unique,
  app_id uuid not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, campaign),
  foreign key (order_id, user_id, order_kind, order_total_minor)
    references public.orders(id, user_id, kind, total_minor) on delete restrict,
  foreign key (order_item_id, order_id, app_id)
    references public.order_items(id, order_id, app_id) on delete restrict
);

-- Only sanitized payment metadata. Card data, secrets and raw webhook bodies
-- are not part of this table or the client API.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  -- A free trial is fulfilled without a payment; it cannot get a fake payment.
  order_kind text not null default 'purchase' check (order_kind = 'purchase'),
  provider text not null,
  provider_payment_id text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0 and refunded_minor <= amount_minor),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'succeeded', 'failed', 'partially_refunded', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_payment_id),
  foreign key (order_id, order_kind) references public.orders(id, kind) on delete restrict
);
create index payments_order on public.payments(order_id);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  payment_id uuid not null references public.payments(id) on delete restrict,
  event_type text not null,
  processed_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);
create index payment_events_payment on public.payment_events(payment_id);

create table public.installation_access (
  order_item_id uuid primary key references public.order_items(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > issued_at)
);

-- A buyer can report progress; this does not prove installation on an iPhone.
create table public.installation_progress (
  order_item_id uuid primary key references public.installation_access(order_item_id) on delete restrict,
  total_steps integer not null check (total_steps between 1 and 50),
  current_step integer not null default 0,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (current_step between 0 and total_steps),
  check (completed_at is null or current_step = total_steps)
);

-- Serialize the first confirmed purchase and trial claim on the same account.
-- Keep this lock when a future payment webhook marks an order paid.
create function public.lock_first_purchase_account() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.paid_at is not null then raise exception 'PURCHASE_HISTORY_IMMUTABLE'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.paid_at is not null and (
    new.paid_at is distinct from old.paid_at or new.user_id is distinct from old.user_id
    or new.kind is distinct from old.kind
  ) then
    raise exception 'PURCHASE_HISTORY_IMMUTABLE';
  end if;
  if new.kind = 'purchase' and new.paid_at is not null
    and (tg_op = 'INSERT' or old.paid_at is null or old.user_id is distinct from new.user_id) then
    perform 1 from public.profiles p where p.user_id = new.user_id for update;
    if not found then raise exception 'PURCHASE_PROFILE_REQUIRED'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.lock_first_purchase_account() from public, anon, authenticated;
create trigger serialize_first_purchase before insert or update or delete on public.orders
  for each row execute function public.lock_first_purchase_account();

-- Called only by a trusted server AFTER it verifies the authenticated user's ID.
-- This RPC issues a trial entitlement, never a payment or a file URL. The current
-- demo does not connect it; all apps are unverified/ineligible by default.
create function public.claim_first_app_trial(
  p_user_id uuid, p_app_id uuid, p_terms_version text, p_idempotency_key text
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_app public.apps%rowtype;
  v_guide public.installation_guides%rowtype;
  v_existing_order uuid;
  v_existing_app uuid;
  v_existing_key text;
  v_existing_terms text;
  v_order_id uuid;
  v_item_id uuid;
  v_issued_at timestamptz;
begin
  if p_user_id is null or p_app_id is null
    or p_terms_version is null or char_length(p_terms_version) not between 1 and 160
    or p_idempotency_key is null or char_length(p_idempotency_key) not between 16 and 160 then
    raise exception 'TRIAL_INVALID_REQUEST';
  end if;

  perform 1 from public.profiles p where p.user_id = p_user_id for update;
  if not found then raise exception 'TRIAL_PROFILE_REQUIRED'; end if;

  select c.order_id, c.app_id, o.idempotency_key, o.terms_version
    into v_existing_order, v_existing_app, v_existing_key, v_existing_terms
    from public.trial_claims c join public.orders o on o.id = c.order_id
    where c.user_id = p_user_id and c.campaign = 'first-app-trial';
  if found then
    if v_existing_app = p_app_id and v_existing_key = p_idempotency_key
      and v_existing_terms = p_terms_version then
      return v_existing_order; -- retry does not extend access or recreate it
    end if;
    if v_existing_key = p_idempotency_key then raise exception 'TRIAL_IDEMPOTENCY_CONFLICT'; end if;
    raise exception 'TRIAL_ALREADY_CLAIMED';
  end if;

  -- Refunded purchases retain paid_at and do not restore first-purchase status.
  if exists (select 1 from public.orders o where o.user_id = p_user_id and o.paid_at is not null) then
    raise exception 'TRIAL_FIRST_PURCHASE_ALREADY_MADE';
  end if;
  if exists (select 1 from public.orders o
    where o.user_id = p_user_id and o.idempotency_key = p_idempotency_key) then
    raise exception 'TRIAL_IDEMPOTENCY_CONFLICT';
  end if;

  select a.* into v_app from public.apps a where a.id = p_app_id for share;
  if not found or not v_app.trial_eligible or v_app.is_demo or not v_app.is_published
    or not v_app.is_available or v_app.installation_verified_at is null
    or v_app.installation_verified_at > now() then
    raise exception 'TRIAL_APP_NOT_READY';
  end if;
  select g.* into v_guide from public.installation_guides g
    where g.id = v_app.active_guide_id and g.app_id = v_app.id for share;
  if not found or v_guide.published_at is null or v_guide.published_at > now()
    or v_guide.access_minutes is null or jsonb_array_length(v_guide.steps) < 1 then
    raise exception 'TRIAL_GUIDE_NOT_READY';
  end if;

  insert into public.orders(user_id, idempotency_key, kind, status, currency, total_minor, terms_version)
    values (p_user_id, p_idempotency_key, 'trial', 'fulfilled', v_app.currency, 0, p_terms_version)
    returning id into v_order_id;
  insert into public.order_items(order_id, order_kind, app_id, guide_id, app_name,
    unit_price_minor, compatibility_snapshot, installation_summary_snapshot, access_minutes, fulfillment_status)
    values (v_order_id, 'trial', v_app.id, v_guide.id, v_app.name,
      0, v_app.compatibility_summary, v_app.installation_summary, v_guide.access_minutes, 'available')
    returning id into v_item_id;
  insert into public.trial_claims(user_id, order_id, order_item_id, app_id)
    values (p_user_id, v_order_id, v_item_id, v_app.id);
  v_issued_at := clock_timestamp();
  insert into public.installation_access(order_item_id, issued_at, expires_at)
    values (v_item_id, v_issued_at, v_issued_at + v_guide.access_minutes * interval '1 minute');
  insert into public.installation_progress(order_item_id, total_steps)
    values (v_item_id, jsonb_array_length(v_guide.steps));
  return v_order_id;
end;
$$;
revoke all on function public.claim_first_app_trial(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_first_app_trial(uuid, uuid, text, text) to service_role;

-- Published guide revisions are immutable so a paid order keeps its exact guide.
-- Create a new revision to change the instructions and switch apps.active_guide_id.
create function public.reject_published_guide_changes() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.published_at is not null then
    raise exception 'Published guide revisions are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.reject_published_guide_changes() from public, anon, authenticated;
create trigger protect_published_guide before update or delete
  on public.installation_guides for each row execute function public.reject_published_guide_changes();

create function public.stamp_installation_progress() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  if new.current_step = new.total_steps then
    new.completed_at := coalesce(old.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_installation_progress() from public, anon, authenticated;
create trigger stamp_progress before update on public.installation_progress
  for each row execute function public.stamp_installation_progress();

alter table public.profiles enable row level security;
alter table public.apps enable row level security;
alter table public.installation_guides enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.trial_claims enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.installation_access enable row level security;
alter table public.installation_progress enable row level security;

-- Remove inherited defaults, then grant the exact client capabilities.
revoke all on public.profiles, public.apps, public.installation_guides,
  public.orders, public.order_items, public.trial_claims, public.payments, public.payment_events,
  public.installation_access, public.installation_progress from public, anon, authenticated;
grant select on public.apps to anon, authenticated;
grant select on public.profiles, public.installation_guides, public.orders,
  public.order_items, public.trial_claims, public.payments, public.installation_access,
  public.installation_progress to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant update (current_step) on public.installation_progress to authenticated;
grant all on public.profiles, public.apps, public.installation_guides,
  public.orders, public.order_items, public.trial_claims, public.payments, public.payment_events,
  public.installation_access, public.installation_progress to service_role;

create policy catalog_published on public.apps for select to anon, authenticated
  using (is_published);
create policy profile_own on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
create policy profile_update_own on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy orders_own on public.orders for select to authenticated
  using ((select auth.uid()) = user_id);
create policy trial_claims_own on public.trial_claims for select to authenticated
  using ((select auth.uid()) = user_id);
create policy order_items_own on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy payments_own on public.payments for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy access_own on public.installation_access for select to authenticated
  using (exists (select 1 from public.order_items i join public.orders o on o.id = i.order_id
    where i.id = order_item_id and o.user_id = (select auth.uid())));
create policy progress_own on public.installation_progress for select to authenticated
  using (exists (select 1 from public.order_items i join public.orders o on o.id = i.order_id
    where i.id = order_item_id and o.user_id = (select auth.uid())));
create policy progress_update_active_own on public.installation_progress for update to authenticated
  using (exists (select 1 from public.installation_access a where a.order_item_id = installation_progress.order_item_id
    and a.status = 'active' and a.expires_at > now()))
  with check (exists (select 1 from public.installation_access a where a.order_item_id = installation_progress.order_item_id
    and a.status = 'active' and a.expires_at > now()));
create policy guide_issued_access on public.installation_guides for select to authenticated
  using (published_at is not null and exists (
    select 1 from public.order_items i
    join public.orders o on o.id = i.order_id
    join public.installation_access a on a.order_item_id = i.id
    where i.guide_id = installation_guides.id and o.user_id = (select auth.uid())
      and (
        (o.kind = 'purchase' and o.status in ('paid', 'partially_refunded'))
        or (o.kind = 'trial' and o.status = 'fulfilled' and exists (
          select 1 from public.trial_claims c where c.order_id = o.id
            and c.user_id = o.user_id and c.order_item_id = i.id and c.app_id = i.app_id
        ))
      ) and i.fulfillment_status = 'available'
      and a.status = 'active' and a.expires_at > now()
  ));

-- No client INSERT/DELETE or payment/order/access UPDATE policies exist.
-- service_role bypasses RLS and must only be used by a trusted server.
commit;
