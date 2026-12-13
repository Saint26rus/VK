-- Draft for self-owned IPA service only. Not applied to hosted Supabase.
-- The service must verify identity, upload ownership/completion and payment with
-- YooKassa before these privileged calls. No browser role can execute them.
begin;

create schema if not exists personal_install_orders;
revoke all on schema personal_install_orders from public, anon, authenticated, service_role;
create table personal_install_orders.orders (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  buyer uuid not null references auth.users(id) on delete restrict,
  upload_id text not null check (upload_id ~ '^[0-9a-f]{32}$'),
  mode text not null check (mode in ('test','live')),
  terms_version text not null check (char_length(terms_version) between 1 and 80),
  upload_expires_at timestamptz not null,
  amount_minor integer not null check (amount_minor in (0,29900)),
  status text not null check (status in ('awaiting_payment','ready','issued','expired','cancelled','refund_due')),
  payment_id uuid unique,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  unique (buyer, upload_id, mode),
  check (amount_minor > 0 or (payment_id is null and paid_at is null and status in ('ready','issued','expired'))),
  check (paid_at is null or (amount_minor > 0 and payment_id is not null)),
  check ((status = 'issued') = (issued_at is not null)),
  check (amount_minor = 0 or status not in ('ready','issued','refund_due') or paid_at is not null)
);
alter table personal_install_orders.orders enable row level security;
revoke all on personal_install_orders.orders from public, anon, authenticated, service_role;
-- A free reservation can lapse, but once issued it stays consumed. Test and
-- production allowances are separate.
create unique index own_ipa_first_free_per_account
  on personal_install_orders.orders (buyer,mode)
  where amount_minor = 0 and status in ('ready','issued');

create function public.tapli_personal_order_prepare(
  p_buyer uuid, p_upload_id text, p_mode text, p_terms_version text,
  p_upload_expires_at timestamptz
) returns table(order_id uuid, amount_minor integer, status text, currency text)
language plpgsql security definer set search_path = '' as $$
declare
  o personal_install_orders.orders%rowtype;
  n timestamptz;
  price integer;
begin
  if p_buyer is null or p_upload_id is null or p_upload_id !~ '^[0-9a-f]{32}$' or p_mode is null or p_mode not in ('test','live')
     or p_terms_version is null or char_length(trim(p_terms_version)) not between 1 and 80
     or p_upload_expires_at is null then
    raise exception 'PERSONAL_ORDER_INVALID';
  end if;
  -- Same ordering for all calls competing for an account's first-free slot.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tapli:own-ipa:'||p_mode||':'||p_buyer::text,0));
  n := clock_timestamp();
  select * into o from personal_install_orders.orders t
   where t.buyer=p_buyer and t.upload_id=p_upload_id and t.mode=p_mode
   for update;
  if found then
    if o.terms_version<>p_terms_version or o.upload_expires_at<>p_upload_expires_at then
      raise exception 'PERSONAL_ORDER_SNAPSHOT_CHANGED';
    end if;
    if o.status in ('ready','awaiting_payment') and o.upload_expires_at<=n then
      update personal_install_orders.orders t
        set status=case when o.paid_at is null then 'expired' else 'refund_due' end
        where t.id=o.id returning t.* into o;
    end if;
    return query select o.id,o.amount_minor,o.status,'RUB'::text;
    return;
  end if;
  if p_upload_expires_at<=n or p_upload_expires_at>n+interval '2 hours' then
    raise exception 'PERSONAL_ORDER_UPLOAD_EXPIRED';
  end if;
  update personal_install_orders.orders t set status='expired'
    where t.buyer=p_buyer and t.mode=p_mode and t.amount_minor=0
      and t.status='ready' and t.upload_expires_at<=n;
  if exists (select 1 from personal_install_orders.orders t where t.buyer=p_buyer
      and t.mode=p_mode and t.amount_minor=0 and t.status='ready') then
    -- Do not silently charge while another tab holds the unused free slot.
    raise exception 'PERSONAL_ORDER_FREE_RESERVED';
  end if;
  price := case when exists (select 1 from personal_install_orders.orders t
    where t.buyer=p_buyer and t.mode=p_mode and t.amount_minor=0 and t.status='issued')
    then 29900 else 0 end;
  insert into personal_install_orders.orders
    (buyer,upload_id,mode,terms_version,upload_expires_at,amount_minor,status)
    values (p_buyer,p_upload_id,p_mode,p_terms_version,p_upload_expires_at,price,
      case when price=0 then 'ready' else 'awaiting_payment' end)
    returning * into o;
  return query select o.id,o.amount_minor,o.status,'RUB'::text;
end $$;

-- Record the provider ID after the idempotent create call. This is separate
-- from settlement: the create result is never proof of payment. Bind even if
-- the upload expired during the provider request so a later charge is traceable.
-- The caller must not *start* a new provider payment for an expired upload.
create function public.tapli_personal_order_bind(
  p_buyer uuid,p_order uuid,p_payment uuid,p_mode text
) returns void language plpgsql security definer set search_path = '' as $$
declare o personal_install_orders.orders%rowtype;
begin
  select * into o from personal_install_orders.orders t
    where t.id=p_order and t.buyer=p_buyer and t.mode=p_mode for update;
  if not found or p_payment is null or o.amount_minor=0 then raise exception 'PERSONAL_ORDER_UNAVAILABLE'; end if;
  if o.payment_id=p_payment then return; end if;
  if o.payment_id is not null or o.status not in ('awaiting_payment','expired')
     then raise exception 'PERSONAL_ORDER_CANNOT_BIND'; end if;
  update personal_install_orders.orders t set payment_id=p_payment where t.id=o.id;
end $$;

-- Call only after a fresh provider GET confirms merchant, order metadata,
-- mode, amount, currency, and paid=true/status=succeeded.
create function public.tapli_personal_order_settle(
  p_order uuid,p_payment uuid,p_mode text,p_amount_minor integer,p_currency text,
  p_provider_status text
) returns text language plpgsql security definer set search_path = '' as $$
declare o personal_install_orders.orders%rowtype;
begin
  if p_provider_status is null or p_provider_status not in ('succeeded','canceled')
     or p_currency is distinct from 'RUB' or p_amount_minor is distinct from 29900 then
    raise exception 'PERSONAL_ORDER_INVALID_PAYMENT';
  end if;
  select * into o from personal_install_orders.orders t
   where t.id=p_order and t.payment_id=p_payment and t.mode=p_mode and t.amount_minor=p_amount_minor
   for update;
  if not found then raise exception 'PERSONAL_ORDER_UNAVAILABLE'; end if;
  if o.paid_at is not null then
    if p_provider_status<>'succeeded' then raise exception 'PERSONAL_ORDER_INVALID_TRANSITION'; end if;
    if o.status='ready' and o.upload_expires_at<=clock_timestamp() then
      update personal_install_orders.orders t set status='refund_due'
        where t.id=o.id returning t.* into o;
    end if;
    return o.status;
  end if;
  if p_provider_status='canceled' then
    update personal_install_orders.orders t set status='cancelled' where t.id=o.id returning t.* into o;
  else
    update personal_install_orders.orders t set paid_at=clock_timestamp(),
      status=case when o.status='cancelled' or o.upload_expires_at<=clock_timestamp()
        then 'refund_due' else 'ready' end where t.id=o.id returning t.* into o;
  end if;
  return o.status;
end $$;

-- Final gate for the same completed upload. Future routes must also enforce
-- this gate server-side before revealing any manifest or package URL.
create function public.tapli_personal_order_issue(
  p_buyer uuid,p_order uuid,p_upload_id text,p_mode text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare o personal_install_orders.orders%rowtype;
begin
  select * into o from personal_install_orders.orders t
    where t.id=p_order and t.buyer=p_buyer and t.upload_id=p_upload_id and t.mode=p_mode
    for update;
  if not found or o.status not in ('ready','issued') then return false; end if;
  if o.upload_expires_at<=clock_timestamp() then
    if o.status='ready' then
      update personal_install_orders.orders t
        set status=case when o.paid_at is null then 'expired' else 'refund_due' end
        where t.id=o.id;
    end if;
    return false;
  end if;
  if o.status='ready' then
    update personal_install_orders.orders t set status='issued',issued_at=clock_timestamp() where t.id=o.id;
  end if;
  return true;
end $$;

revoke all on function public.tapli_personal_order_prepare(uuid,text,text,text,timestamptz),
  public.tapli_personal_order_bind(uuid,uuid,uuid,text),
  public.tapli_personal_order_settle(uuid,uuid,text,integer,text,text),
  public.tapli_personal_order_issue(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.tapli_personal_order_prepare(uuid,text,text,text,timestamptz),
  public.tapli_personal_order_bind(uuid,uuid,uuid,text),
  public.tapli_personal_order_settle(uuid,uuid,text,integer,text,text),
  public.tapli_personal_order_issue(uuid,uuid,text,text) to service_role;
commit;
