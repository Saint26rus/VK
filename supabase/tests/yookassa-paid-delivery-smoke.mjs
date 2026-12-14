// Local Postgres only. No provider, customer, file or storage requests.
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const alice = randomUUID(),
  bob = randomUUID(),
  payment = randomUUID();
const file = (user, item) =>
  rows("select * from public.tapli_ota_file($1,$2)", [user, item]);
const create = (user, item, m = "a", d = "b") =>
  rows("select * from public.tapli_ota_create($1,$2,$3,$4)", [
    user,
    item,
    m.repeat(64),
    d.repeat(64),
  ]);
const resolve = (scope, key) =>
  rows("select * from public.tapli_ota_resolve($1,$2)", [
    scope,
    key.repeat(64),
  ]);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text primary key, public boolean not null);
    create table storage.objects(bucket_id text, name text, version text, metadata jsonb);
    grant usage on schema storage to service_role;
    grant select on storage.buckets, storage.objects to service_role;
  `);
  for (const name of [
    "schema",
    "private-delivery",
    "trial-delivery",
    "trial-drive",
    "ota-installer",
    "yookassa-sales",
    "yookassa-paid-delivery",
  ]) {
    await db.exec(
      await readFile(new URL("../" + name + ".sql", import.meta.url), "utf8"),
    );
  }
  await rows("insert into auth.users values ($1),($2)", [alice, bob]);
  await db.exec(`
    insert into public.profiles(user_id) select id from auth.users;
    insert into public.apps(slug,name,category,icon_key,price_minor,is_published)
      values ('demo-app','Test','other','fixture',14900,true);
    insert into public.installation_guides(app_id,version,title,method_name,steps,access_minutes,published_at)
      select id,1,'Guide','Fixture','[{"title":"Test"}]',60,now() from public.apps;
    update public.apps set active_guide_id=(select id from public.installation_guides),
      is_demo=false,is_available=true,trial_eligible=true,installation_verified_at=now();
    insert into private_delivery.artifacts(app_id,bundle_identifier,short_version,bundle_version,
      storage_provider,storage_bucket,object_key,object_version,content_sha256,byte_size,status,
      signature_verified_at,installation_verified_at,signing_valid_until)
      select id,'com.example.fixture','1','1','google_drive','test-folder-123','test-file-123','revision-1',
        repeat('c',64),100,'ready',now()-interval '1 minute',now()-interval '1 minute',now()+interval '10 days'
      from public.apps;
    insert into private_delivery.distribution_approvals(artifact_id,rights_reference,valid_until)
      select id,'fixture-only',now()+interval '9 days' from private_delivery.artifacts;
    update private_delivery.sales_settings set enabled=true;
    set role service_role;
  `);
  const [{ orderId }] = await rows(
    `
    select (public.tapli_sale_reserve($1,array['demo-app'],14900,$2,'2026-12-13',repeat('c',64),
      public.tapli_sale_preflight($1,array['demo-app'],14900,$2,'2026-12-13',repeat('c',64)))->>'orderId') as "orderId"
  `,
    [alice, randomUUID()],
  );
  const [{ id: item }] = await rows(
    "select id from public.order_items where order_id=$1",
    [orderId],
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role; set role " + role);
    await assert.rejects(() => file(alice, item), /permission denied/);
    await assert.rejects(() => create(alice, item), /permission denied/);
    await assert.rejects(() => resolve("manifest", "a"), /permission denied/);
  }
  await db.exec("reset role; set role service_role");
  const apply = (status) =>
    rows("select public.tapli_sale_apply($1,$2,$3)", [
      orderId,
      payment,
      status,
    ]);
  const refund = (amount) =>
    rows("select public.tapli_sale_refund($1,$2,$3)", [
      orderId,
      payment,
      amount,
    ]);
  await apply("pending");
  assert.deepEqual(await file(alice, item), []);
  assert.deepEqual(await create(alice, item), []);
  await apply("succeeded");
  assert.deepEqual(await file(bob, item), []);
  assert.deepEqual(await create(bob, item), []);
  assert.equal((await file(alice, item))[0].file_id, "test-file-123");
  assert.equal((await create(alice, item)).length, 1);
  assert.equal(
    (await resolve("manifest", "a"))[0].bundle_identifier,
    "com.example.fixture",
  );
  assert.deepEqual(await resolve("download", "a"), []);
  await db.exec(
    "reset role; update private_delivery.trial_settings set enabled=true; set role service_role",
  );
  assert.deepEqual(
    await rows("select * from public.tapli_drive_file($1,$2)", [alice, item]),
    [],
    "No raw paid download",
  );
  await db.exec(
    "reset role; update private_delivery.sales_settings set enabled=false; set role service_role",
  );
  assert.equal(
    (await create(alice, item, "c", "d")).length,
    1,
    "Existing access survives paused sales",
  );
  assert.deepEqual(
    await resolve("download", "b"),
    [],
    "Superseded ticket denied",
  );
  for (const change of [
    "update public.payments set status='pending'",
    "update public.payments set provider='other'",
    "update public.payments set amount_minor=1",
    "update public.installation_access set status='revoked'",
    "update private_delivery.distribution_approvals set revoked_at=now()",
    "delete from private_delivery.sale_builds",
  ]) {
    await db.exec("begin; reset role; " + change + "; set role service_role");
    assert.deepEqual(await file(alice, item), [], change);
    assert.deepEqual(await create(alice, item, "e", "f"), [], change);
    assert.deepEqual(await resolve("manifest", "c"), [], change);
    assert.deepEqual(await resolve("download", "d"), [], change);
    await db.exec("rollback");
  }
  await refund(100);
  assert.equal((await resolve("download", "d")).length, 1);
  await refund(14900);
  assert.deepEqual(await file(alice, item), []);
  assert.deepEqual(await resolve("download", "d"), []);
  assert.deepEqual(await create(alice, item, "e", "f"), []);
  await db.exec(
    "reset role; update private_delivery.trial_settings set enabled=true; set role service_role",
  );
  const [{ id: trial }] = await rows(
    `select public.tapli_claim_drive_trial($1,app_id,'trial-pilot-v1',id) as id from private_delivery.artifacts`,
    [bob],
  );
  assert.equal((await file(bob, trial)).length, 1);
  assert.equal((await create(bob, trial, "e", "f")).length, 1);
  assert.equal((await resolve("download", "f")).length, 1);
  await db.exec(
    "reset role; update private_delivery.trial_settings set enabled=false; set role service_role",
  );
  assert.deepEqual(await resolve("download", "f"), []);
  console.log(
    "PASS: verified YooKassa purchase, ownership, repeating OTA, revocation, refund, isolated trial and raw downloads",
  );
} finally {
  await db.close();
}
