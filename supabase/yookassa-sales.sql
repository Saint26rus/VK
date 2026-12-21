-- Requires the base schema, private delivery, trial delivery and trial-drive.
-- This migration does not publish apps, open checkout or approve any build.
-- Only a trusted backend may call these RPCs after authenticating the buyer
-- or independently checking a notification with YooKassa.
begin;

create table private_delivery.sales_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  terms_version text not null check (char_length(terms_version) between 1 and 160)
);
insert into private_delivery.sales_settings (terms_version) values ('2026-12-13');

-- The server fingerprints the receipt configuration, merchant and verified
-- email. The unhashed customer email is not copied into a payment record.
create table private_delivery.sale_commands (
  order_id uuid primary key references public.orders(id) on delete restrict,
  slugs text[] not null check (cardinality(slugs) between 1 and 44),
  config_hash text not null check (config_hash ~ '^[0-9a-f]{64}$')
);

-- Reservation and entitlement are distinct. Pin the file BEFORE the payment
-- request. Its read entitlement can only be created after verified settlement.
create table private_delivery.sale_builds (
  item_id uuid primary key references public.order_items(id) on delete restrict,
  artifact_id uuid not null references private_delivery.artifacts(id) on delete restrict
);
create index sale_builds_artifact on private_delivery.sale_builds(artifact_id);

alter table private_delivery.sales_settings enable row level security;
alter table private_delivery.sale_commands enable row level security;
alter table private_delivery.sale_builds enable row level security;
revoke all on private_delivery.sales_settings, private_delivery.sale_commands,
  private_delivery.sale_builds from public, anon, authenticated, service_role;
grant select on private_delivery.sales_settings to service_role;
-- FOR SHARE requires at least one updatable column. singleton can only be true.
grant update (singleton) on private_delivery.sales_settings to service_role;
grant select, insert on private_delivery.sale_commands, private_delivery.sale_builds to service_role;

create view private_delivery.sale_candidates with (security_invoker = true) as
select a.id as app_id, a.slug, a.name, a.price_minor, a.compatibility_summary,
       a.installation_summary, g.id as guide_id, g.access_minutes, f.artifact_id,
       b.installation_verified_at
from public.apps a
join public.installation_guides g on g.id=a.active_guide_id and g.app_id=a.id
join private_delivery.approved_drive_files f on f.app_id=a.id
join private_delivery.artifacts b on b.id=f.artifact_id
join private_delivery.distribution_approvals r on r.artifact_id=b.id
where a.is_published and a.is_available and not a.is_demo
  and a.installation_verified_at <= now() and a.currency='RUB'
  and a.price_minor between 1 and 100000000 and a.name !~ '[[:cntrl:]]'
  and g.published_at <= now() and g.access_minutes is not null
  and jsonb_array_length(g.steps)>0
  and least(r.valid_until,b.signing_valid_until) > now()+g.access_minutes*interval '1 minute';
revoke all on private_delivery.sale_candidates from public, anon, authenticated;
grant select on private_delivery.sale_candidates to service_role;

create function public.tapli_sales_ready() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from private_delivery.sales_settings where enabled)
     and exists (select 1 from private_delivery.sale_candidates);
$$;

-- Exactly two selectors: authenticated buyer + order, or a known provider ID.
-- Never use an order ID supplied in the notification to establish a binding.
create function public.tapli_sale_lookup(p_order_id uuid, p_user_id uuid, p_payment_id text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'orderId', o.id, 'amountMinor', o.total_minor, 'paymentId', p.provider_payment_id,
    'status', o.status, 'configHash', c.config_hash,
    'requiresAttention', o.status in ('paid','partially_refunded') and bool_or(i.fulfillment_status='unavailable'),
    'items', jsonb_agg(jsonb_build_object(
      'description', 'Установка и помощь · ' || i.app_name,
      'amountMinor', i.unit_price_minor
    ) order by i.id)
  )
  from public.orders o
  join private_delivery.sale_commands c on c.order_id=o.id
  join public.order_items i on i.order_id=o.id
  left join public.payments p on p.order_id=o.id and p.provider='yookassa'
  where o.kind='purchase' and o.currency='RUB' and (
    (p_payment_id is null and o.id=p_order_id and o.user_id=p_user_id)
    or (p_order_id is null and p_user_id is null and p.provider_payment_id=p_payment_id)
  )
  group by o.id, c.config_hash, p.provider_payment_id;
$$;

-- Only the private Edge Function uses the Drive revision metadata and only
-- for preflight. It is not part of lookup, apply, or any browser response.
create function private_delivery.sale_checkout(p_order_id uuid, p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.tapli_sale_lookup(p_order_id,p_user_id,null) || jsonb_build_object(
    'sources',coalesce(jsonb_agg(to_jsonb(f) order by f.artifact_id),'[]'::jsonb)
  )
  from public.order_items i
  join private_delivery.sale_builds b on b.item_id=i.id
  join private_delivery.approved_drive_files f on f.artifact_id=b.artifact_id and f.app_id=i.app_id
  where i.order_id=p_order_id;
$$;
revoke all on function private_delivery.sale_checkout(uuid,uuid) from public, anon, authenticated;
grant execute on function private_delivery.sale_checkout(uuid,uuid) to service_role;

-- A temporary Drive failure must not create an order that blocks later carts.
-- Inspect the exact files first, without locks, reservations or provider calls.
-- A retry always checks its pinned artifacts, even if a newer build is ready.
create function public.tapli_sale_preflight(
  p_user_id uuid, p_slugs text[], p_total_minor bigint, p_key uuid,
  p_terms text, p_config_hash text
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  existing record;
  sources jsonb;
  total bigint;
begin
  if not exists (select 1 from private_delivery.sales_settings where enabled and terms_version=p_terms)
    then raise exception 'SALE_CLOSED'; end if;
  if not exists (select 1 from public.profiles where user_id=p_user_id)
    then raise exception 'SALE_PROFILE_REQUIRED'; end if;
  if p_key is null or p_slugs is null or cardinality(p_slugs) not between 1 and 44
    or array_ndims(p_slugs) <> 1 or array_position(p_slugs,null) is not null
    or p_config_hash is null or p_config_hash !~ '^[0-9a-f]{64}$'
    then raise exception 'SALE_INVALID'; end if;
  select o.*, c.config_hash, c.slugs into existing
    from public.orders o join private_delivery.sale_commands c on c.order_id=o.id
    where o.user_id=p_user_id and o.idempotency_key=p_key::text;
  if found then
    if existing.slugs <> array(select s from unnest(p_slugs) s order by s)
      or existing.total_minor is distinct from p_total_minor
      or existing.terms_version <> p_terms or existing.config_hash <> p_config_hash
      then raise exception 'SALE_CONFLICT'; end if;
    if existing.status <> 'pending_payment' then return '[]'::jsonb; end if;
    sources := private_delivery.sale_checkout(existing.id,p_user_id)->'sources';
  else
    select jsonb_agg(to_jsonb(f) order by f.artifact_id), sum(c.price_minor)
      into sources, total
      from (
        select distinct on (slug) slug, artifact_id, price_minor
        from private_delivery.sale_candidates where slug=any(p_slugs)
        order by slug, installation_verified_at desc, artifact_id
      ) c
      join private_delivery.approved_drive_files f on f.artifact_id=c.artifact_id;
    if total is distinct from p_total_minor then raise exception 'SALE_PRICE_CHANGED'; end if;
  end if;
  if jsonb_array_length(sources) is distinct from cardinality(p_slugs)
    then raise exception 'SALE_INVALID'; end if;
  return sources;
end;
$$;

create function public.tapli_sale_reserve(
  p_user_id uuid, p_slugs text[], p_total_minor bigint, p_key uuid,
  p_terms text, p_config_hash text, p_sources jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
  cart text[];
  slug_value text;
  candidate private_delivery.sale_candidates%rowtype;
  existing record;
  order_uuid uuid;
  item_uuid uuid;
  total bigint := 0;
begin
  if p_user_id is null or p_key is null or p_slugs is null or array_ndims(p_slugs) <> 1
    or cardinality(p_slugs) not between 1 and 44 or p_total_minor is null
    or p_total_minor not between 1 and 100000000 or p_config_hash is null
    or p_config_hash !~ '^[0-9a-f]{64}$' then raise exception 'SALE_INVALID'; end if;
  select array_agg(distinct s order by s) into cart from unnest(p_slugs) s
    where length(s) <= 120 and s ~ '^[a-z0-9]+(-[a-z0-9]+)*$';
  if cardinality(cart) is distinct from cardinality(p_slugs) then
    raise exception 'SALE_INVALID';
  end if;
  perform 1 from private_delivery.sales_settings
    where enabled and terms_version=p_terms for share;
  if not found then raise exception 'SALE_CLOSED'; end if;
  perform 1 from public.profiles where user_id=p_user_id for update;
  if not found then raise exception 'SALE_PROFILE_REQUIRED'; end if;

  select o.*, c.config_hash, c.slugs into existing
    from public.orders o join private_delivery.sale_commands c on c.order_id=o.id
    where o.user_id=p_user_id and o.idempotency_key=p_key::text for update of o;
  if found then
    if existing.slugs <> cart or existing.total_minor <> p_total_minor
      or existing.terms_version <> p_terms or existing.config_hash <> p_config_hash
      then raise exception 'SALE_CONFLICT'; end if;
    if existing.status='pending_payment' then
      if existing.created_at <= clock_timestamp()-interval '23 hours' then
        raise exception 'SALE_RECONCILIATION_REQUIRED';
      end if;
      -- A retry must never switch to a different file or revive a withdrawn app.
      if exists (
        select 1 from public.order_items i join private_delivery.sale_builds b on b.item_id=i.id
        where i.order_id=existing.id and not exists (
          select 1 from private_delivery.sale_candidates f
          where f.app_id=i.app_id and f.artifact_id=b.artifact_id and f.guide_id=i.guide_id
        )
      ) then raise exception 'SALE_UNAVAILABLE'; end if;
      snapshot := private_delivery.sale_checkout(existing.id,p_user_id);
      if snapshot->'sources' is distinct from p_sources
        or jsonb_array_length(p_sources) is distinct from cardinality(cart)
        then raise exception 'SALE_BUILD_CHANGED'; end if;
      return snapshot;
    end if;
    return private_delivery.sale_checkout(existing.id,p_user_id);
  end if;

  -- Validate every requested line in canonical order. Any missing line or
  -- price mismatch aborts the entire transaction, including the draft order.
  insert into public.orders(user_id,idempotency_key,kind,currency,total_minor,terms_version)
    values(p_user_id,p_key::text,'purchase','RUB',p_total_minor,p_terms) returning id into order_uuid;
  foreach slug_value in array cart loop
    select f.* into candidate from private_delivery.sale_candidates f
      join public.apps a on a.id=f.app_id and a.slug=f.slug and a.is_available
      join private_delivery.artifacts b on b.id=f.artifact_id and b.status='ready'
      join private_delivery.distribution_approvals r on r.artifact_id=b.id and r.revoked_at is null
      where f.slug=slug_value and a.price_minor=f.price_minor and a.active_guide_id=f.guide_id
      order by f.installation_verified_at desc, f.artifact_id limit 1 for share of a,b,r;
    if not found then raise exception 'SALE_UNAVAILABLE'; end if;
    if exists (
      select 1 from public.orders o join public.order_items i on i.order_id=o.id
      left join public.installation_access a on a.order_item_id=i.id
      where o.user_id=p_user_id and i.app_id=candidate.app_id and (
        o.status='pending_payment'
        or (a.status='active' and a.expires_at>now())
        or (o.status='paid' and i.fulfillment_status='unavailable')
      )
    ) then raise exception 'SALE_ALREADY_ORDERED'; end if;
    total := total + candidate.price_minor;
    insert into public.order_items(order_id,app_id,guide_id,app_name,unit_price_minor,
      compatibility_snapshot,installation_summary_snapshot,access_minutes)
    values(order_uuid,candidate.app_id,candidate.guide_id,candidate.name,candidate.price_minor,
      candidate.compatibility_summary,candidate.installation_summary,candidate.access_minutes)
      returning id into item_uuid;
    insert into private_delivery.sale_builds(item_id,artifact_id)
      values(item_uuid,candidate.artifact_id);
  end loop;
  if total <> p_total_minor then raise exception 'SALE_PRICE_CHANGED'; end if;
  insert into private_delivery.sale_commands(order_id,slugs,config_hash)
    values(order_uuid,cart,p_config_hash);
  -- Compare the complete approved source records under the reservation locks.
  -- A changed build, revision, or checksum rolls the whole transaction back.
  snapshot := private_delivery.sale_checkout(order_uuid,p_user_id);
  if snapshot->'sources' is distinct from p_sources
    or jsonb_array_length(p_sources) is distinct from cardinality(cart)
    then raise exception 'SALE_BUILD_CHANGED'; end if;
  return snapshot;
end;
$$;

-- A create response only binds a pending payment. A separate verified GET
-- must precede every terminal transition. Reconciliation remains available
-- when new checkouts are disabled.
create function public.tapli_sale_apply(p_order_id uuid, p_payment_id text, p_status text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  sale public.orders%rowtype;
  payment public.payments%rowtype;
  item record;
  issued timestamptz;
begin
  if p_payment_id is null or p_payment_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or p_status is null or p_status not in ('pending','succeeded','canceled')
    then raise exception 'PAYMENT_INVALID'; end if;

  -- Same lock order as reserve and trial claim.
  perform 1 from public.profiles u join public.orders o on o.user_id=u.user_id
    where o.id=p_order_id for update of u;
  if not found then raise exception 'SALE_PROFILE_REQUIRED'; end if;
  select o.* into strict sale from public.orders o
    join private_delivery.sale_commands c on c.order_id=o.id
    where o.id=p_order_id and o.kind='purchase' and o.currency='RUB' for update of o;
  select p.* into payment from public.payments p
    where p.order_id=sale.id and p.provider='yookassa' for update;
  if not found then
    if sale.status <> 'pending_payment' or p_status <> 'pending'
      then raise exception 'PAYMENT_UNBOUND'; end if;
    insert into public.payments(order_id,provider,provider_payment_id,amount_minor,currency,status)
      values(sale.id,'yookassa',p_payment_id,sale.total_minor,'RUB','pending')
      returning * into payment;
  end if;
  if payment.provider_payment_id <> p_payment_id or payment.amount_minor <> sale.total_minor
    or payment.currency <> 'RUB' then raise exception 'PAYMENT_MISMATCH'; end if;
  if sale.status <> 'pending_payment' then
    if (sale.status='cancelled' and p_status='succeeded')
      or (sale.paid_at is not null and p_status='canceled')
      then raise exception 'PAYMENT_CONFLICT'; end if;
    return public.tapli_sale_lookup(sale.id,sale.user_id,null);
  end if;
  if payment.status <> 'pending' then raise exception 'PAYMENT_CONFLICT'; end if;

  insert into public.payment_events(provider,provider_event_id,payment_id,event_type)
    values('yookassa',p_payment_id||':'||p_status,payment.id,'payment.'||p_status)
    on conflict (provider,provider_event_id) do nothing;
  if p_status='canceled' then
    update public.payments set status='failed',updated_at=now() where id=payment.id;
    update public.orders set status='cancelled' where id=sale.id;
    update public.order_items set fulfillment_status='unavailable' where order_id=sale.id;
  elsif p_status='succeeded' then
    update public.payments set status='succeeded',updated_at=now() where id=payment.id;
    update public.orders set status='paid',paid_at=clock_timestamp() where id=sale.id;
    for item in
      select i.id, i.app_id, i.access_minutes, b.artifact_id, jsonb_array_length(g.steps) as steps
      from public.order_items i
      join public.installation_guides g on g.id=i.guide_id
      left join private_delivery.sale_builds b on b.item_id=i.id
      where i.order_id=sale.id order by i.id for update of i
    loop
      -- A revoked build must never be swapped for another one after payment.
      -- Preserve the paid record, flag the item for support and grant no access.
      perform 1 from private_delivery.approved_drive_files f
        join private_delivery.artifacts a on a.id=f.artifact_id
        join private_delivery.distribution_approvals r on r.artifact_id=a.id
        join public.apps app on app.id=a.app_id and not app.is_demo
        where f.artifact_id=item.artifact_id and f.app_id=item.app_id
        and least(a.signing_valid_until,r.valid_until) > clock_timestamp()+item.access_minutes*interval '1 minute'
        for share of a,r,app;
      if not found then
        update public.order_items set fulfillment_status='unavailable' where id=item.id;
        continue;
      end if;
      issued := clock_timestamp();
      update public.order_items set fulfillment_status='available' where id=item.id;
      insert into public.installation_access(order_item_id,issued_at,expires_at)
        values(item.id,issued,issued+item.access_minutes*interval '1 minute');
      insert into public.installation_progress(order_item_id,total_steps) values(item.id,item.steps);
      insert into private_delivery.entitlement_artifacts(order_item_id,user_id,artifact_id)
        values(item.id,sale.user_id,item.artifact_id);
    end loop;
  end if;
  return public.tapli_sale_lookup(sale.id,sale.user_id,null);
end;
$$;

-- The trusted caller supplies the cumulative refunded_amount from a freshly
-- checked payment, never a delta or an amount from the notification body.
create function public.tapli_sale_refund(p_order_id uuid,p_payment_id text,p_refunded_minor bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  sale public.orders%rowtype;
  payment public.payments%rowtype;
  next_status text;
begin
  -- A verified refund can arrive before payment.succeeded. Apply both
  -- transitions in this transaction so a full refund never exposes access.
  -- apply rejects unbound payments and serializes on profile then order.
  perform public.tapli_sale_apply(p_order_id,p_payment_id,'succeeded');
  select o.* into strict sale from public.orders o
    join private_delivery.sale_commands c on c.order_id=o.id
    where o.id=p_order_id and o.kind='purchase' and o.paid_at is not null
      and o.status in ('paid','partially_refunded','refunded') for update of o;
  select p.* into strict payment from public.payments p
    where p.order_id=sale.id and p.provider='yookassa' and p.provider_payment_id=p_payment_id
      and p.status in ('succeeded','partially_refunded','refunded')
      and p.currency='RUB' and p.amount_minor=sale.total_minor for update;
  if p_refunded_minor is null or p_refunded_minor not between 1 and sale.total_minor
    then raise exception 'REFUND_INVALID'; end if;
  if p_refunded_minor <= payment.refunded_minor then
    return jsonb_build_object('orderId',sale.id,'status',sale.status);
  end if;
  next_status := case when p_refunded_minor=sale.total_minor then 'refunded' else 'partially_refunded' end;
  update public.payments set status=next_status,refunded_minor=p_refunded_minor,updated_at=now()
    where id=payment.id;
  update public.orders set status=next_status where id=sale.id;
  insert into public.payment_events(provider,provider_event_id,payment_id,event_type)
    values('yookassa',p_payment_id||':refund:'||p_refunded_minor::text,payment.id,'refund.succeeded');
  -- Aggregate partial refunds don't identify the affected order items.
  if next_status='refunded' then
    update public.order_items set fulfillment_status='refunded' where order_id=sale.id;
    update public.installation_access a set status='revoked' from public.order_items i
      where i.id=a.order_item_id and i.order_id=sale.id;
    update private_delivery.install_sessions s set revoked_at=clock_timestamp(),revocation_reason='refund'
      from public.order_items i where i.id=s.order_item_id and i.order_id=sale.id and s.revoked_at is null;
  end if;
  return jsonb_build_object('orderId',sale.id,'status',next_status);
end;
$$;

revoke all on function public.tapli_sales_ready(),
  public.tapli_sale_preflight(uuid,text[],bigint,uuid,text,text),
  public.tapli_sale_reserve(uuid,text[],bigint,uuid,text,text,jsonb),
  public.tapli_sale_lookup(uuid,uuid,text), public.tapli_sale_apply(uuid,text,text),
  public.tapli_sale_refund(uuid,text,bigint) from public, anon, authenticated;
grant execute on function public.tapli_sales_ready(),
  public.tapli_sale_preflight(uuid,text[],bigint,uuid,text,text),
  public.tapli_sale_reserve(uuid,text[],bigint,uuid,text,text,jsonb),
  public.tapli_sale_lookup(uuid,uuid,text), public.tapli_sale_apply(uuid,text,text),
  public.tapli_sale_refund(uuid,text,bigint) to service_role;
commit;
