// Isolated PostgreSQL check; never connects to a hosted project.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
`);
await db.exec(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const app = '33333333-3333-4333-8333-333333333333';
const guide = '44444444-4444-4444-8444-444444444444';
const order = '55555555-5555-4555-8555-555555555555';
const item = '66666666-6666-4666-8666-666666666666';
const payment = '77777777-7777-4777-8777-777777777777';
const query = sql => db.query(sql);
const rows = async sql => (await query(sql)).rows;
const denied = async sql => { await assert.rejects(() => query(sql), /permission denied/); };
await db.exec(`
  insert into auth.users(id) values ('${alice}'),('${bob}');
  insert into public.profiles(user_id,display_name) values ('${alice}','A'),('${bob}','B');
  insert into public.apps(id,slug,name,category,icon_key,price_minor,is_published)
    values ('${app}','demo','Demo','services','demo',29900,true);
  insert into public.apps(slug,name,category,icon_key,price_minor) values ('hidden','Hidden','music','demo',29900);
  insert into public.installation_guides(id,app_id,version,title,method_name,steps,access_minutes,published_at)
    values ('${guide}','${app}',1,'Guide','Confirmed method','[{"title":"One"},{"title":"Two"}]',60,now());
  update public.apps set active_guide_id='${guide}',is_demo=false,is_available=true where id='${app}';
  insert into public.orders(id,user_id,idempotency_key,status,currency,total_minor,terms_version,paid_at)
    values ('${order}','${alice}','key-key-key-key-1','paid','RUB',29900,'v1',now());
  insert into public.order_items(id,order_id,app_id,guide_id,app_name,unit_price_minor,compatibility_snapshot,installation_summary_snapshot,access_minutes,fulfillment_status)
    values ('${item}','${order}','${app}','${guide}','Demo',29900,'Requirements','Summary',60,'available');
  insert into public.payments(id,order_id,provider,provider_payment_id,amount_minor,currency,status)
    values ('${payment}','${order}','test','payment-1',29900,'RUB','succeeded');
  insert into public.payment_events(provider,provider_event_id,payment_id,event_type)
    values ('test','event-1','${payment}','succeeded');
`);
await assert.rejects(() => query(`update public.installation_guides set title='Changed' where id='${guide}'`), /immutable/);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
assert.equal((await rows('select * from public.orders')).length, 1);
assert.equal((await rows('select * from public.order_items')).length, 1);
assert.equal((await rows('select * from public.payments')).length, 1);
assert.equal((await rows('select * from public.installation_access')).length, 0);
assert.equal((await rows('select * from public.installation_guides')).length, 0);
await db.exec(`reset role;
  insert into public.installation_access(order_item_id,expires_at) values ('${item}',now()+interval '1 hour');
  insert into public.installation_progress(order_item_id,total_steps) values ('${item}',2);
  set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
assert.equal((await rows('select * from public.installation_access')).length, 1);
assert.equal((await rows('select * from public.installation_guides')).length, 1);
await db.exec(`reset role; update public.orders set status='pending_payment',paid_at=null where id='${order}';
  set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
assert.equal((await rows('select * from public.installation_guides')).length,0);
await db.exec(`reset role; update public.orders set status='paid',paid_at=now() where id='${order}';
  set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
await denied(`update public.orders set status='refunded' where id='${order}'`);
await denied(`update public.order_items set unit_price_minor=1 where id='${item}'`);
await denied(`update public.installation_access set expires_at=now()+interval '10 years' where order_item_id='${item}'`);
await denied('select * from public.payment_events');
await denied(`update public.installation_progress set total_steps=1 where order_item_id='${item}'`);
await denied(`update public.profiles set user_id='${bob}' where user_id='${alice}'`);
await db.exec(`update public.profiles set display_name='Alice' where user_id='${alice}';
  update public.installation_progress set current_step=2 where order_item_id='${item}'`);
assert.equal((await rows('select current_step,completed_at from public.installation_progress'))[0].current_step,2);
assert.ok((await rows('select completed_at from public.installation_progress'))[0].completed_at);
await assert.rejects(() => query(`update public.installation_progress set current_step=3 where order_item_id='${item}'`), /check constraint/);
await db.exec(`select set_config('request.jwt.claim.sub','${bob}',false)`);
for (const table of ['orders','order_items','payments','installation_access','installation_progress','installation_guides']) {
  assert.equal((await rows(`select * from public.${table}`)).length, 0, `Bob must not read ${table}`);
}
assert.equal((await query(`update public.profiles set display_name='Hacked' where user_id='${alice}'`)).affectedRows, 0);
await db.exec(`reset role; update public.installation_access set expires_at=issued_at+interval '1 microsecond' where order_item_id='${item}';
  set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
assert.equal((await rows('select * from public.installation_guides')).length,0);
assert.equal((await query(`update public.installation_progress set current_step=1 where order_item_id='${item}'`)).affectedRows,0);
await db.exec(`reset role; update public.installation_access set expires_at=issued_at+interval '1 hour' where order_item_id='${item}';
  update public.orders set status='refunded' where id='${order}';
  update public.order_items set fulfillment_status='refunded' where id='${item}';
  update public.installation_access set status='revoked' where order_item_id='${item}';
  set role authenticated; select set_config('request.jwt.claim.sub','${alice}',false)`);
assert.equal((await rows('select * from public.installation_guides')).length,0);
await db.exec('reset role; set role anon');
assert.equal((await rows('select * from public.apps')).length,1);
await denied('select * from public.orders');
await denied('select * from public.installation_guides');
await db.exec('reset role');
await assert.rejects(() => query(`insert into public.payment_events(provider,provider_event_id,payment_id,event_type) values ('test','event-1','${payment}','succeeded')`), /unique constraint/);
const rls = await rows(`select relname from pg_class join pg_namespace on pg_namespace.oid=relnamespace where nspname='public' and relkind='r' and not relrowsecurity`);
assert.deepEqual(rls, []);
console.log('PASS: schema applies; own-order access; protected guide access; client payment/price/access writes denied; progress writes and constraints; other-user isolation; expired/refunded access; anonymous isolation; webhook deduplication; RLS on all public tables.');
await db.close();
