// Isolated Postgres fixtures. No provider requests, secrets or real purchases.
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const q = (sql, args = []) => db.query(sql, args);
const value = async (sql, args = []) =>
  Object.values((await q(sql, args)).rows[0])[0];
const alice = uuid(),
  bob = uuid(),
  carol = uuid();
const terms = "2026-12-13",
  hash = "a".repeat(64);
const ready = () => value("select public.tapli_sales_ready()");
const preflight = (args) =>
  value("select public.tapli_sale_preflight($1,$2,$3,$4,$5,$6)", args);
const reserveChecked = (args, sources) =>
  value("select public.tapli_sale_reserve($1,$2,$3,$4,$5,$6,$7::jsonb)", [
    ...args,
    JSON.stringify(sources),
  ]);
const reserve = async (
  user,
  key,
  slugs = ["alpha", "beta"],
  total = 34800,
  config = hash,
) => {
  const args = [user, slugs, total, key, terms, config];
  return reserveChecked(args, await preflight(args));
};
const lookup = (order, user, payment = null) =>
  value("select public.tapli_sale_lookup($1,$2,$3)", [order, user, payment]);
const apply = (order, payment, state) =>
  value("select public.tapli_sale_apply($1,$2,$3)", [order, payment, state]);
const refund = (order, payment, amount) =>
  value("select public.tapli_sale_refund($1,$2,$3)", [order, payment, amount]);
const access = async () =>
  (
    await q(`
  select i.id, a.issued_at, a.expires_at, b.artifact_id
  from public.order_items i
  join public.installation_access a on a.order_item_id=i.id
  join private_delivery.entitlement_artifacts b on b.order_item_id=i.id
  order by i.app_name
`)
  ).rows;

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
  for (const file of [
    "schema",
    "private-delivery",
    "trial-delivery",
    "trial-drive",
    "ota-installer",
    "yookassa-sales",
  ])
    await db.exec(
      await readFile(new URL("../" + file + ".sql", import.meta.url), "utf8"),
    );
  await q("insert into auth.users values ($1),($2),($3)", [alice, bob, carol]);
  await q("insert into public.profiles(user_id) select id from auth.users");
  const files = [];
  for (const [slug, price] of [
    ["alpha", 14900],
    ["beta", 19900],
  ]) {
    const app = uuid(),
      guide = uuid(),
      file = uuid();
    files.push(file);
    await q(
      `insert into public.apps(id,slug,name,category,icon_key,price_minor,is_published)
             values ($1,$2,$2,'other','fixture',$3,true)`,
      [app, slug, price],
    );
    await q(
      `insert into public.installation_guides(id,app_id,version,title,method_name,steps,access_minutes,published_at)
             values ($1,$2,1,'Guide','Fixture','[{"title":"Test"}]',60,now())`,
      [guide, app],
    );
    await q(
      `update public.apps set active_guide_id=$2,is_demo=false,is_available=true,
             trial_eligible=true,installation_verified_at=now() where id=$1`,
      [app, guide],
    );
    await q(
      `insert into private_delivery.artifacts(id,app_id,bundle_identifier,short_version,bundle_version,
        storage_provider,storage_bucket,object_key,object_version,content_sha256,byte_size,status,
        signature_verified_at,installation_verified_at,signing_valid_until)
        values ($1,$2,'com.example.fixture','1','1','google_drive','test-folder-123',$3,'revision-1',$4,
        100,'ready',now()-interval '1 minute',now()-interval '1 minute',now()+interval '10 days')`,
      [file, app, "test-file-" + slug, "c".repeat(64)],
    );
    await q(
      `insert into private_delivery.distribution_approvals(artifact_id,rights_reference,valid_until)
             values ($1,'fixture-only',now()+interval '9 days')`,
      [file],
    );
  }
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(ready, /permission denied/);
    await assert.rejects(
      () => refund(uuid(), uuid(), 100),
      /permission denied/,
    );
    await assert.rejects(
      () => value("select * from private_delivery.sale_commands"),
      /permission denied/,
    );
    await assert.rejects(
      () => value("select * from private_delivery.sale_builds"),
      /permission denied/,
    );
    await assert.rejects(() => reserve(alice, uuid()), /permission denied/);
    await assert.rejects(
      () => reserveChecked([alice, ["alpha"], 14900, uuid(), terms, hash], []),
      /permission denied/,
    );
    await assert.rejects(() => lookup(uuid(), alice), /permission denied/);
    await assert.rejects(
      () => apply(uuid(), uuid(), "succeeded"),
      /permission denied/,
    );
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  assert.equal(await ready(), false);
  await assert.rejects(
    () => q("update private_delivery.sales_settings set enabled=true"),
    /permission denied/,
  );
  await assert.rejects(() => reserve(alice, uuid()));
  await db.exec(`reset role;
    update private_delivery.sales_settings set enabled=true;
    update private_delivery.trial_settings set enabled=true;
    set role service_role`);
  assert.equal(await ready(), true);
  await assert.rejects(() => reserve(alice, uuid(), [], 14900), /SALE_INVALID/);
  await assert.rejects(
    () => reserve(alice, uuid(), [null], 14900),
    /SALE_INVALID/,
  );
  await assert.rejects(() => reserve(uuid(), uuid()), /SALE_PROFILE_REQUIRED/);
  await assert.rejects(
    () => reserve(alice, uuid(), ["alpha"], 14900, "invalid"),
    /SALE_INVALID/,
  );
  await assert.rejects(() => reserve(alice, uuid(), ["alpha", "alpha"], 29800));
  await assert.rejects(() => reserve(alice, uuid(), ["alpha", "beta"], 1));
  await assert.rejects(() =>
    reserve(alice, uuid(), ["alpha", "missing"], 14900),
  );
  await db.exec(
    `reset role; update public.apps set is_available=false where slug='beta'; set role service_role`,
  );
  await assert.rejects(() => reserve(alice, uuid()));
  assert.equal(Number(await value("select count(*) from public.orders")), 0);
  await db.exec(
    `reset role; update public.apps set is_available=true where slug='beta'; set role service_role`,
  );

  const key = uuid(),
    payment = uuid();
  const args = [alice, ["alpha", "beta"], 34800, key, terms, hash];
  const checked = await preflight(args);
  assert.equal(checked.length, 2);
  for (const field of [
    "artifact_id",
    "revision_id",
    "file_id",
    "content_sha256",
    "byte_size",
  ]) {
    const changed = structuredClone(checked);
    changed[0][field] = "changed";
    await assert.rejects(
      () => reserveChecked(args, changed),
      /SALE_BUILD_CHANGED/,
    );
  }
  await assert.rejects(() => reserveChecked(args, []), /SALE_BUILD_CHANGED/);
  assert.equal(Number(await value("select count(*) from public.orders")), 0);
  const sale = await reserve(alice, key);
  const order = sale.orderId;
  assert.equal(sale.status, "pending_payment");
  assert.equal(sale.paymentId, null);
  assert.equal(sale.configHash, hash);
  assert.equal(sale.amountMinor, 34800);
  assert.deepEqual(sale.items.map((i) => i.amountMinor).sort(), [14900, 19900]);
  assert.deepEqual(await reserve(alice, key), sale);
  assert.deepEqual(await preflight(args), checked);
  await assert.rejects(
    () => reserveChecked(args, [checked[0]]),
    /SALE_BUILD_CHANGED/,
  );
  assert.deepEqual(await reserve(alice, key, ["beta", "alpha"]), sale);
  await assert.rejects(
    () => reserve(alice, uuid(), ["alpha"], 14900),
    /SALE_ALREADY_ORDERED/,
  );
  await assert.rejects(
    () => apply(order, payment, "succeeded"),
    /PAYMENT_UNBOUND/,
  );
  await assert.rejects(
    () => apply(order, payment, "pending-payment"),
    /PAYMENT_INVALID/,
  );
  await assert.rejects(() => reserve(alice, key, ["alpha"], 14900));
  await assert.rejects(() =>
    reserve(alice, key, ["alpha", "beta"], 34800, "d".repeat(64)),
  );
  assert.equal(await lookup(order, bob), null);
  assert.equal(await lookup(order, null), null);
  assert.equal(await lookup(null, null, payment), null);
  const { sources, ...withoutSources } = sale;
  assert.equal(sources.length, 2);
  assert.deepEqual(sources.map((s) => s.file_id).sort(), [
    "test-file-alpha",
    "test-file-beta",
  ]);
  assert.ok(
    sources.every(
      (s) =>
        s.folder_id === "test-folder-123" &&
        s.byte_size === 100 &&
        s.content_sha256 === "c".repeat(64) &&
        s.revision_id === "revision-1",
    ),
  );
  assert.deepEqual(await lookup(order, alice), withoutSources);
  await assert.rejects(() => refund(order, payment, 100), /PAYMENT_UNBOUND/);
  const pending = await apply(order, payment, "pending");
  assert.equal(pending.paymentId, payment);
  await assert.rejects(() => refund(order, payment, 34801), /REFUND_INVALID/);
  assert.deepEqual(
    await lookup(order, alice),
    pending,
    "Invalid refund must roll back settlement too",
  );
  assert.equal(await lookup(order, bob, payment), null);
  assert.deepEqual(await lookup(null, null, payment), pending);
  assert.deepEqual(await apply(order, payment, "pending"), pending);
  await assert.rejects(() => apply(order, uuid(), "pending"));
  assert.deepEqual(await access(), []);
  await db.exec(
    "reset role; update public.apps set price_minor=59900 where slug='alpha'; set role service_role",
  );
  assert.deepEqual((await lookup(order, alice)).items, sale.items);
  const paid = await apply(order, payment, "succeeded");
  assert.equal(paid.status, "paid");
  assert.equal(paid.requiresAttention, false);
  assert.deepEqual(await apply(order, payment, "pending"), paid);
  await assert.rejects(
    () => apply(order, payment, "canceled"),
    /PAYMENT_CONFLICT/,
  );
  assert.equal(paid.amountMinor, 34800);
  const issued = await access();
  assert.deepEqual(
    issued.map((row) => row.artifact_id),
    files,
  );
  assert.deepEqual(await apply(order, payment, "succeeded"), paid);
  assert.deepEqual(await access(), issued);
  assert.equal(Number(await value("select count(*) from public.payments")), 1);
  assert.equal(
    Number(await value("select count(*) from public.trial_claims")),
    0,
  );
  assert.equal(
    Number(
      await value("select count(*) from public.tapli_drive_candidates($1)", [
        alice,
      ]),
    ),
    0,
  );
  await db.exec(
    "reset role; update public.apps set price_minor=14900 where slug='alpha'; set role service_role",
  );
  await assert.rejects(() => reserve(alice, uuid()));

  const canceledOrder = (await reserve(bob, uuid())).orderId;
  const canceledId = uuid();
  await assert.rejects(() => apply(canceledOrder, payment, "pending"));
  await apply(canceledOrder, canceledId, "pending");
  assert.equal(
    (await apply(canceledOrder, canceledId, "canceled")).status,
    "cancelled",
  );
  assert.deepEqual(await access(), issued);
  assert.equal(
    Number(
      await value("select count(*) from public.tapli_drive_candidates($1)", [
        bob,
      ]),
    ),
    2,
  );

  await assert.rejects(
    () => apply(canceledOrder, canceledId, "succeeded"),
    /PAYMENT_CONFLICT/,
  );
  const staleKey = uuid();
  const stale = await reserve(carol, staleKey);
  await db.exec("reset role");
  await q(
    "update public.orders set created_at=now()-interval '24 hours' where id=$1",
    [stale.orderId],
  );
  await db.exec("set role service_role");
  await assert.rejects(() => reserve(carol, staleKey));

  const held = await reserve(bob, uuid(), ["beta"], 19900);
  const heldId = uuid();
  await apply(held.orderId, heldId, "pending");
  await db.exec("reset role");
  await q(
    `update private_delivery.artifacts set status='revoked', revoked_at=now(),
            revocation_reason='operator' where id=$1`,
    [files[1]],
  );
  await db.exec("set role service_role");
  const missing = await apply(held.orderId, heldId, "succeeded");
  assert.equal(missing.status, "paid");
  assert.equal(missing.requiresAttention, true);
  assert.equal(
    await value(
      "select fulfillment_status from public.order_items where order_id=$1",
      [held.orderId],
    ),
    "unavailable",
  );
  assert.deepEqual(await access(), issued);
  const delayedOrder = (await reserve(bob, uuid(), ["alpha"], 14900)).orderId;
  const delayedPayment = uuid();
  await apply(delayedOrder, delayedPayment, "pending");

  // Reconciliation is independent of the switch for new purchases.
  await db.exec(
    "reset role; update private_delivery.sales_settings set enabled=false; set role service_role",
  );
  await assert.rejects(() => refund(order, canceledId, 100));
  await assert.rejects(() => refund(order, payment, 34801), /REFUND_INVALID/);
  await assert.rejects(() => refund(order, payment, 0), /REFUND_INVALID/);
  const partial = await refund(order, payment, 14900);
  assert.deepEqual(partial, { orderId: order, status: "partially_refunded" });
  assert.deepEqual(await refund(order, payment, 14900), partial);
  assert.deepEqual(await refund(order, payment, 500), partial);
  assert.equal(
    Number(
      await value(
        "select refunded_minor from public.payments where order_id=$1",
        [order],
      ),
    ),
    14900,
  );
  assert.equal(
    Number(
      await value(
        "select count(*) from public.installation_access where status='active'",
      ),
    ),
    2,
  );
  assert.deepEqual(await access(), issued);
  const full = await refund(order, payment, 34800);
  assert.deepEqual(full, { orderId: order, status: "refunded" });
  assert.deepEqual(await refund(order, payment, 34800), full);
  assert.deepEqual(await refund(order, payment, 14900), full);
  assert.equal((await apply(order, payment, "succeeded")).status, "refunded");
  assert.equal(
    Number(
      await value(
        "select count(*) from public.installation_access where status='revoked'",
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      await value(
        "select count(*) from public.order_items where order_id=$1 and fulfillment_status='refunded'",
        [order],
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      await value(
        "select count(*) from public.payment_events e join public.payments p on p.id=e.payment_id where p.order_id=$1 and event_type='refund.succeeded'",
        [order],
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      await value("select count(*) from public.tapli_drive_candidates($1)", [
        alice,
      ]),
    ),
    0,
    "Refunded purchases do not restore a free trial",
  );
  // A missed success notification is reconciled atomically with a full refund.
  assert.deepEqual(await refund(delayedOrder, delayedPayment, 14900), {
    orderId: delayedOrder,
    status: "refunded",
  });
  assert.equal((await lookup(delayedOrder, bob)).status, "refunded");
  assert.equal(
    (await apply(delayedOrder, delayedPayment, "succeeded")).status,
    "refunded",
  );
  assert.equal(
    Number(
      await value(
        "select count(*) from public.installation_access where status='active'",
      ),
    ),
    0,
  );
  assert.equal(
    Number(
      await value(
        "select count(*) from public.orders where id=$1 and paid_at is not null",
        [delayedOrder],
      ),
    ),
    1,
  );
  console.log(
    "PASS: YooKassa sales gates, ownership, price snapshots, one payment per order, idempotent fulfillment, cancellation, stale retries, revocation and cumulative refunds",
  );
} finally {
  await db.close();
}
