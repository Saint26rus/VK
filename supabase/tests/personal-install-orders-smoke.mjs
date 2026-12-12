import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);

const db = new PGlite();
const sql = async (q, p = []) => (await db.query(q, p)).rows;
const val = async (q, p) => Object.values((await sql(q, p))[0])[0];
const A = randomUUID(),
  B = randomUUID();
const upload = () => randomUUID().replaceAll("-", "");
const exp = new Date(Date.now() + 55 * 60000).toISOString();
const prep = async (user, u, mode = "test", expiry = exp, terms = "v1") =>
  (
    await sql(
      "select * from public.tapli_personal_order_prepare($1,$2,$3,$4,$5)",
      [user, u, mode, terms, expiry],
    )
  )[0];
const bind = (a, o, p, mode = "test") =>
  sql("select public.tapli_personal_order_bind($1,$2,$3,$4)", [
    a,
    o.order_id,
    p,
    mode,
  ]);
const settle = (
  o,
  p,
  mode = "test",
  price = 29900,
  currency = "RUB",
  status = "succeeded",
) =>
  val("select public.tapli_personal_order_settle($1,$2,$3,$4,$5,$6)", [
    o.order_id,
    p,
    mode,
    price,
    currency,
    status,
  ]);
const issue = (a, o, u, mode = "test") =>
  val("select public.tapli_personal_order_issue($1,$2,$3,$4)", [
    a,
    o.order_id,
    u,
    mode,
  ]);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
  `);
  await sql("insert into auth.users values ($1),($2)", [A, B]);
  await db.exec(
    await readFile(
      new URL("../personal-install-orders.sql", import.meta.url),
      "utf8",
    ),
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(() => prep(A, upload()), /permission denied/);
    await assert.rejects(
      () => sql("select * from personal_install_orders.orders"),
      /permission denied/,
    );
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const a = upload(),
    b = upload(),
    c = upload(),
    d = upload(),
    f = upload();
  await assert.rejects(
    () => prep(A, upload(), "test", new Date(Date.now() - 1000).toISOString()),
    /UPLOAD_EXPIRED/,
  );
  const free = await prep(A, a);
  assert.equal(free.amount_minor, 0);
  assert.equal(free.status, "ready");
  assert.deepEqual(await prep(A, a), free);
  await assert.rejects(() => prep(A, a, "test", exp, "v2"), /SNAPSHOT_CHANGED/);
  await assert.rejects(() => prep(A, b), /FREE_RESERVED/);
  assert.equal(await issue(B, free, a), false);
  assert.equal(await issue(A, free, b), false);
  assert.equal(await issue(A, free, a, "live"), false);
  assert.equal(await issue(A, free, a), true);
  assert.equal(await issue(A, free, a), true);
  assert.equal((await prep(A, b)).amount_minor, 29900);
  assert.equal((await prep(A, a, "live")).amount_minor, 0);
  assert.equal((await prep(B, c)).amount_minor, 0);

  const paid = await prep(A, b),
    payment = randomUUID();
  assert.equal(paid.currency, "RUB");
  assert.equal(await issue(A, paid, b), false);
  await assert.rejects(() => bind(B, paid, payment), /UNAVAILABLE/);
  await assert.rejects(() => bind(A, free, randomUUID()), /UNAVAILABLE/);
  await bind(A, paid, payment);
  await bind(A, paid, payment);
  await assert.rejects(() => bind(A, paid, randomUUID()), /CANNOT_BIND/);
  await assert.rejects(() => settle(paid, payment, "live"), /UNAVAILABLE/);
  await assert.rejects(
    () => settle(paid, payment, "test", 1),
    /INVALID_PAYMENT/,
  );
  await assert.rejects(
    () => settle(paid, payment, "test", 29900, "USD"),
    /INVALID_PAYMENT/,
  );
  await assert.rejects(() => settle(paid, randomUUID()), /UNAVAILABLE/);
  assert.equal(await settle(paid, payment), "ready");
  assert.equal(await settle(paid, payment), "ready");
  assert.equal(await issue(A, paid, b), true);
  assert.equal(await settle(paid, payment), "issued");
  await assert.rejects(
    () => settle(paid, payment, "test", 29900, "RUB", "canceled"),
    /INVALID_TRANSITION/,
  );

  const late = await prep(A, d),
    stopped = await prep(A, f),
    latePay = randomUUID(),
    stoppedPay = randomUUID();
  const staleUpload = upload(),
    stale = await prep(A, staleUpload),
    stalePay = randomUUID();
  const lostUpload = upload(),
    lost = await prep(A, lostUpload),
    lostPay = randomUUID();
  await bind(A, stale, stalePay);
  assert.equal(await settle(stale, stalePay), "ready");
  await bind(A, stopped, stoppedPay);
  assert.equal(
    await settle(stopped, stoppedPay, "test", 29900, "RUB", "canceled"),
    "cancelled",
  );
  assert.equal(await issue(A, stopped, f), false);
  await db.exec("reset role");
  await sql(
    "update personal_install_orders.orders set upload_expires_at=now()-interval '1 second' where id in ($1,$2,$3,$4)",
    [late.order_id, (await prep(B, c)).order_id, stale.order_id, lost.order_id],
  );
  await db.exec("set role service_role");
  await bind(A, late, latePay);
  assert.equal(await settle(late, latePay), "refund_due");
  assert.equal(await issue(A, stale, staleUpload), false);
  assert.equal(await settle(stale, stalePay), "refund_due");
  assert.equal(
    await settle(stopped, stoppedPay, "test", 29900, "RUB", "succeeded"),
    "refund_due",
  );
  assert.equal(await issue(A, late, d), false);
  assert.equal((await prep(B, upload())).amount_minor, 0);
  console.log("PASS: own-IPA service order ledger (ephemeral PostgreSQL)");
} finally {
  await db.close();
}
