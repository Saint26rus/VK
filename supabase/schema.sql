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
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'cancelled', 'partially_refunded', 'refunded')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  total_minor bigint not null check (total_minor >= 0),
  terms_version text not null check (char_length(terms_version) > 0),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (user_id, idempotency_key),
  check ((status in ('paid', 'partially_refunded', 'refunded')) = (paid_at is not null))
);
create index orders_user_created on public.orders(user_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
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
  foreign key (guide_id, app_id) references public.installation_guides(id, app_id)
    on delete restrict
);
create index order_items_app on public.order_items(app_id);
create index order_items_guide on public.order_items(guide_id);

-- Only sanitized payment metadata. Card data, secrets and raw webhook bodies
-- are not part of this table or the client API.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null,
  provider_payment_id text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0 and refunded_minor <= amount_minor),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'succeeded', 'failed', 'partially_refunded', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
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
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.installation_access enable row level security;
alter table public.installation_progress enable row level security;

-- Remove inherited defaults, then grant the exact client capabilities.
revoke all on public.profiles, public.apps, public.installation_guides,
  public.orders, public.order_items, public.payments, public.payment_events,
  public.installation_access, public.installation_progress from public, anon, authenticated;
grant select on public.apps to anon, authenticated;
grant select on public.profiles, public.installation_guides, public.orders,
  public.order_items, public.payments, public.installation_access,
  public.installation_progress to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant update (current_step) on public.installation_progress to authenticated;
grant all on public.profiles, public.apps, public.installation_guides,
  public.orders, public.order_items, public.payments, public.payment_events,
  public.installation_access, public.installation_progress to service_role;

create policy catalog_published on public.apps for select to anon, authenticated
  using (is_published);
create policy profile_own on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
create policy profile_update_own on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy orders_own on public.orders for select to authenticated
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
create policy guide_paid_access on public.installation_guides for select to authenticated
  using (published_at is not null and exists (
    select 1 from public.order_items i
    join public.orders o on o.id = i.order_id
    join public.installation_access a on a.order_item_id = i.id
    where i.guide_id = installation_guides.id and o.user_id = (select auth.uid())
      and o.status in ('paid', 'partially_refunded') and i.fulfillment_status = 'available'
      and a.status = 'active' and a.expires_at > now()
  ));

-- No client INSERT/DELETE or payment/order/access UPDATE policies exist.
-- service_role bypasses RLS and must only be used by a trusted server.
commit;
