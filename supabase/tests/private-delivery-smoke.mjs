// Isolated PostgreSQL checks only: no URL, credentials, storage or hosted project.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDownloadLinks } from '../../src/server/download-links.ts';
import { postgresDownloadLinks } from '../../src/server/download-links-postgres.ts';
import { downloadLinkResponse } from '../../src/server/download-links-http.ts';

const db = new PGlite();
const query = (sql, params = []) => db.query(sql, params);
const rows = async (sql, params) => (await query(sql, params)).rows;
let sequence = 0;
const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
const hash = value => createHash('sha256').update(value).digest('hex');
const rejected = (sql, params, pattern = /constraint|IMMUTABLE|NOT_READY|LIFETIME_INVALID/) =>
  assert.rejects(() => query(sql, params), pattern);
const withRollback = async action => {
  await db.exec('begin');
  try { await action(); } finally { await db.exec('rollback'); }
};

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
  `);
  await db.exec(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../private-delivery.sql', import.meta.url), 'utf8'));

  const alice = id(), bob = id(), app = id(), guide = id(), otherApp = id(), otherGuide = id();
  await query('insert into auth.users(id) values ($1),($2)', [alice, bob]);
  await query('insert into public.profiles(user_id) values ($1),($2)', [alice, bob]);
  for (const [appId, guideId, slug] of [[app, guide, 'one'], [otherApp, otherGuide, 'two']]) {
    await query(`insert into public.apps(id,slug,name,category,icon_key,price_minor,is_published)
      values ($1,$2,'Fixture','services','fixture',19900,true)`, [appId, slug]);
    await query(`insert into public.installation_guides(id,app_id,version,title,method_name,steps,access_minutes,published_at)
      values ($1,$2,1,'Guide','Verified method','[{"title":"Install"}]',60,now())`, [guideId, appId]);
    await query(`update public.apps set active_guide_id=$2,is_demo=false,is_available=true,
      trial_eligible=true,installation_verified_at=now() where id=$1`, [appId, guideId]);
  }
  await db.exec('set role service_role');

  const artifact = async ({ appId = app, status = 'ready', verify = '-1 minute', signing = '2 hours', key } = {}) => {
    const artifactId = id(), sha = hash(artifactId);
    await query(`insert into private_delivery.artifacts
      (id,app_id,bundle_identifier,short_version,bundle_version,storage_provider,storage_bucket,
       object_key,content_sha256,byte_size,status,signature_verified_at,installation_verified_at,signing_valid_until)
      values ($1,$2,'com.example.fixture','1.0','1','supabase','ipa-private',$3,$4,1000,$5,
        clock_timestamp()+$6::interval,clock_timestamp()+$6::interval,clock_timestamp()+$7::interval)`,
      [artifactId, appId, key ?? `builds/${sha}.ipa`, sha, status, verify, signing]);
    return artifactId;
  };
  const purchase = async ({ status = 'paid', issued = '-1 minute', expires = '1 hour', paid = '-1 minute', appId = app, guideId = guide } = {}) => {
    const orderId = id(), itemId = id();
    await query(`insert into public.orders(id,user_id,idempotency_key,status,currency,total_minor,terms_version,paid_at)
      values ($1,$2,$3,$4,'RUB',19900,'v1',case when $4 in ('paid','partially_refunded','refunded')
        then clock_timestamp()+$5::interval else null end)`, [orderId, alice, `fixture-${orderId}`, status, paid]);
    await query(`insert into public.order_items(id,order_id,app_id,guide_id,app_name,unit_price_minor,
      compatibility_snapshot,installation_summary_snapshot,access_minutes,fulfillment_status)
      values ($1,$2,$3,$4,'Fixture',19900,'iOS','Install',60,'available')`, [itemId, orderId, appId, guideId]);
    await query(`insert into public.installation_access(order_item_id,issued_at,expires_at)
      values ($1,clock_timestamp()+$2::interval,clock_timestamp()+$3::interval)`, [itemId, issued, expires]);
    return { orderId, itemId };
  };
  const bind = (itemId, artifactId, userId = alice) => query(`insert into private_delivery.entitlement_artifacts
    (order_item_id,user_id,artifact_id) values ($1,$2,$3)`, [itemId, userId, artifactId]);
  const sessionSql = `insert into private_delivery.install_sessions
    (id,user_id,order_item_id,artifact_id,key_version,manifest_token_hash,download_token_hash,issued_at,expires_at)
    values ($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+$8::interval,clock_timestamp()+$9::interval)`;
  const sessionArgs = (itemId, artifactId, extra = {}) => {
    const sessionId = id();
    return [sessionId, extra.user ?? alice, itemId, artifactId, extra.keyVersion ?? '2026.12-v1',
      extra.manifestHash ?? hash(`manifest:${sessionId}`), extra.downloadHash ?? hash(`download:${sessionId}`),
      extra.issued ?? '-1 second', extra.expires ?? '20 minutes'];
  };
  const authorize = (args, scope = 'manifest', digest = scope === 'manifest' ? args[5] : args[6]) =>
    rows('select * from private_delivery.authorized_session($1,$2,$3)', [args[0], scope, digest]);

  const build = await artifact(), nextBuild = await artifact(), wrongAppBuild = await artifact({ appId: otherApp });
  const { orderId, itemId } = await purchase();
  await assert.rejects(() => bind(itemId, build, bob), /NOT_READY/);
  await assert.rejects(() => bind(itemId, wrongAppBuild), /NOT_READY/);
  for (const status of ['pending_payment', 'cancelled', 'refunded']) {
    const unavailable = await purchase({ status });
    await assert.rejects(() => bind(unavailable.itemId, build), /NOT_READY/, status);
  }
  for (const options of [{ paid: '1 hour' }, { issued: '1 minute' }, { issued: '-2 hours', expires: '-1 hour' }]) {
    const unavailable = await purchase(options);
    await assert.rejects(() => bind(unavailable.itemId, build), /NOT_READY/);
  }
  for (const options of [{ status: 'draft' }, { verify: '1 minute' }, { verify: '-2 hours', signing: '-1 hour' }]) {
    const unavailableBuild = await artifact(options);
    await assert.rejects(() => bind(itemId, unavailableBuild), /NOT_READY/);
  }
  const revokedBuild = await artifact();
  await query(`update private_delivery.artifacts set status='revoked',revoked_at=clock_timestamp(),revocation_reason='operator' where id=$1`, [revokedBuild]);
  await assert.rejects(() => bind(itemId, revokedBuild), /NOT_READY/);
  await rejected(`update private_delivery.artifacts set status='ready',revoked_at=null where id=$1`, [revokedBuild], /REVOCATION_IMMUTABLE/);
  for (const key of ['../file.ipa', 'builds/../file.ipa', 'builds/..', 'https://other.invalid/file.ipa', 'bad\nfile.ipa']) {
    await assert.rejects(() => artifact({ status: 'draft', key }), /check constraint/, `Unsafe object key: ${JSON.stringify(key)}`);
  }
  await assert.rejects(() => artifact({ key: 'unversioned-latest.ipa' }), /check constraint/, 'Ready builds require an immutable object version or a hash-addressed key');

  await bind(itemId, build);
  const granted = sessionArgs(itemId, build);
  await query(sessionSql, granted);
  for (let retry = 0; retry < 3; retry++) {
    assert.equal((await authorize(granted)).length, 1, 'Manifest retries remain valid');
    assert.equal((await authorize(granted, 'download')).length, 1, 'Download retries/HEAD/Range do not consume the grant');
  }
  assert.equal((await authorize(granted, 'download', granted[5])).length, 0, 'Scope substitution denied');
  assert.equal((await authorize(granted, 'unknown', granted[5])).length, 0);
  assert.equal((await authorize(granted, 'manifest', hash('wrong'))).length, 0);
  assert.equal((await authorize(granted, 'manifest', 'not-a-digest')).length, 0);
  assert.equal((await rows('select * from private_delivery.authorized_session($1,$2,$3)', [id(), 'manifest', granted[5]])).length, 0);

  await rejected(sessionSql, sessionArgs(itemId, nextBuild), /foreign key constraint/);
  await rejected(sessionSql, sessionArgs(itemId, build, { user: bob }), /NOT_READY|foreign key/);
  for (const extra of [{ expires: '31 minutes' }, { issued: '1 minute' }, { issued: '-2 minutes', expires: '-1 minute' },
    { keyVersion: 'a'.repeat(33) }, { keyVersion: '.invalid' }, { manifestHash: 'raw-token' },
    { manifestHash: hash('same'), downloadHash: hash('same') }]) {
    await rejected(sessionSql, sessionArgs(itemId, build, extra));
  }
  await withRollback(async () => {
    await query(`update public.installation_access set expires_at=clock_timestamp()+interval '10 minutes' where order_item_id=$1`, [itemId]);
    assert.equal((await authorize(granted)).length, 0, 'Shortened access must bound an existing session too');
    await rejected(sessionSql, sessionArgs(itemId, build), /LIFETIME_INVALID/);
  });
  const shortBuild = await artifact({ signing: '10 minutes' });
  const shortOrder = await purchase();
  await bind(shortOrder.itemId, shortBuild);
  await rejected(sessionSql, sessionArgs(shortOrder.itemId, shortBuild), /LIFETIME_INVALID/);
  const expiring = sessionArgs(itemId, build, { expires: '100 milliseconds' });
  await query(sessionSql, expiring);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await authorize(expiring)).length, 0, 'Expired sessions are denied on subsequent requests');

  for (const [column, value] of [['object_key', 'changed.ipa'], ['object_version', 'changed'], ['content_sha256', hash('changed')],
    ['bundle_identifier', 'com.changed.app'], ['signing_valid_until', new Date(Date.now() + 86400000).toISOString()]]) {
    await rejected(`update private_delivery.artifacts set ${column}=$2 where id=$1`, [build, value], /IMMUTABLE/);
  }
  await rejected(`update private_delivery.artifacts set status='draft' where id=$1`, [build], /STATUS_TRANSITION_INVALID/);
  // Even an administrative SQL update cannot rebind the item; service_role has no UPDATE grant.
  await rejected(`update private_delivery.entitlement_artifacts set artifact_id=$2 where order_item_id=$1`, [itemId, nextBuild], /permission denied/);
  await db.exec('reset role');
  await rejected(`update private_delivery.entitlement_artifacts set artifact_id=$2 where order_item_id=$1`, [itemId, nextBuild], /BINDING_IMMUTABLE/);
  await db.exec('set role service_role');
  for (const [column, value] of [['artifact_id', nextBuild], ['user_id', bob], ['key_version', 'v2'],
    ['manifest_token_hash', hash('replacement')], ['download_token_hash', hash('replacement')],
    ['expires_at', new Date(Date.now() + 60_000).toISOString()]]) {
    await rejected(`update private_delivery.install_sessions set ${column}=$2 where id=$1`, [granted[0], value], /IDENTITY_IMMUTABLE/);
  }

  const invalidations = [
    [`update public.installation_access set status='revoked' where order_item_id=$1`, [itemId]],
    [`update public.installation_access set expires_at=issued_at+interval '1 microsecond' where order_item_id=$1`, [itemId]],
    [`update public.installation_access set issued_at=clock_timestamp()+interval '1 minute' where order_item_id=$1`, [itemId]],
    [`update public.orders set status='refunded' where id=$1`, [orderId]],
    [`update public.order_items set fulfillment_status='refunded' where id=$1`, [itemId]],
    [`update private_delivery.artifacts set status='revoked',revoked_at=clock_timestamp(),revocation_reason='operator' where id=$1`, [build]],
    [`update private_delivery.install_sessions set revoked_at=clock_timestamp(),revocation_reason='operator' where id=$1`, [granted[0]]],
    [`update public.apps set is_available=false,is_demo=true where id=$1`, [app]],
  ];
  for (const [sql, params] of invalidations) {
    await withRollback(async () => {
      await query(sql, params);
      assert.equal((await authorize(granted)).length, 0, sql);
      assert.equal((await authorize(granted, 'download')).length, 0, sql);
    });
    assert.equal((await authorize(granted)).length, 1, 'Rollback restores fixture only');
  }
  await withRollback(async () => {
    await query(`update private_delivery.install_sessions set revoked_at=clock_timestamp() where id=$1`, [granted[0]]);
    await rejected(`update private_delivery.install_sessions set revoked_at=null where id=$1`, [granted[0]], /REVOCATION_IMMUTABLE/);
  });
  await withRollback(async () => {
    await query(`update public.apps set is_available=false,is_published=false where id=$1`, [app]);
    await query(`update public.orders set status='partially_refunded' where id=$1`, [orderId]);
    assert.equal((await authorize(granted)).length, 1, 'Delisting and another item refund do not remove available item rights');
  });

  // Real trial RPC, not a made-up paid order or payment record.
  const trialOrder = (await rows(`select public.claim_first_app_trial($1,$2,'v1','trial-private-smoke-01') as id`, [bob, app]))[0].id;
  const trialItem = (await rows('select id from public.order_items where order_id=$1', [trialOrder]))[0].id;
  await bind(trialItem, build, bob);
  const trialSession = sessionArgs(trialItem, build, { user: bob });
  await query(sessionSql, trialSession);
  assert.equal((await authorize(trialSession)).length, 1);
  await withRollback(async () => {
    await query(`delete from public.trial_claims where order_item_id=$1`, [trialItem]);
    assert.equal((await authorize(trialSession)).length, 0, 'Fulfilled trial without its actual claim is insufficient');
  });

  // Integration: real reference database behind link generation; all apps are fixtures.
  const key = Buffer.alloc(32, 217);
  let simulatedClock = null;
  const delivery = createDownloadLinks({
    repository: postgresDownloadLinks(db),
    publicOrigin: 'https://tapli.example',
    currentKeyVersion: 'test-v1',
    getKey: version => version === 'test-v1' ? key : undefined,
    now: () => simulatedClock ?? Date.now(),
  });
  const ticketFrom = url => new URL(url).searchParams.get('ticket');
  const manifestTicketFrom = links => ticketFrom(new URL(links.installUrl).searchParams.get('url'));
  assert.equal(await delivery.issue(bob, itemId), null, 'Cannot issue for another owner');
  const unpaid = await purchase({status: 'pending_payment'});
  assert.equal(await delivery.issue(alice, unpaid.itemId), null, 'Unpaid item receives no links');
  const paidLinks = await delivery.issue(alice, itemId);
  assert.ok(paidLinks, 'Paid app receives links');
  const downloadTicket = ticketFrom(paidLinks.downloadUrl);
  const manifestTicket = manifestTicketFrom(paidLinks);
  assert.match(paidLinks.downloadUrl, /^https:\/\/tapli\.example\/api\/install\/package\.ipa\?ticket=/);
  assert.notEqual(manifestTicket, downloadTicket);
  const xml = await delivery.manifest(manifestTicket);
  assert.ok(xml.includes(paidLinks.downloadUrl), 'Manifest references the same authorized package');
  assert.equal(xml.includes('ipa-private'), false, 'Manifest discloses no bucket');
  assert.deepEqual(await delivery.authorizePackage(downloadTicket), {artifactId: build});
  assert.equal(await delivery.authorizePackage(manifestTicket), null, 'Manifest token is not a package token');
  assert.equal(await delivery.manifest(downloadTicket), null, 'Package token is not a manifest token');
  assert.equal(await delivery.manifest('bad'), null);

  const otherPurchase = await purchase({appId: otherApp, guideId: otherGuide});
  await bind(otherPurchase.itemId, wrongAppBuild);
  const otherLinks = await delivery.issue(alice, otherPurchase.itemId);
  assert.ok(otherLinks);
  assert.notEqual(otherLinks.downloadUrl, paidLinks.downloadUrl);
  assert.deepEqual(await delivery.authorizePackage(ticketFrom(otherLinks.downloadUrl)), {artifactId: wrongAppBuild});
  const trialLinks = await delivery.issue(bob, trialItem);
  assert.ok(trialLinks, 'First free item receives links without a payment');
  assert.deepEqual(await delivery.authorizePackage(ticketFrom(trialLinks.downloadUrl)), {artifactId: build});
  await assert.rejects(() => query(
    `select public.claim_first_app_trial($1,$2,'v1','trial-private-smoke-02')`, [bob, otherApp],
  ), /TRIAL_ALREADY_CLAIMED/, 'Another app cannot use the same free offer');
  await withRollback(async () => {
    await query("update public.orders set status='refunded' where id=$1", [orderId]);
    assert.equal(await delivery.manifest(manifestTicket), null);
    assert.equal(await delivery.authorizePackage(downloadTicket), null);
    assert.equal(await delivery.issue(alice, itemId), null);
    assert.deepEqual(await delivery.authorizePackage(ticketFrom(otherLinks.downloadUrl)), {artifactId: wrongAppBuild});
  });
  simulatedClock = paidLinks.expiresAt;
  assert.equal(await delivery.authorizePackage(downloadTicket), null, 'Ticket expires at its deadline');
  simulatedClock = null;
  const request = (origin = 'https://tapli.example') => new Request(
    'https://tapli.example/api/install/sessions', {
      method: 'POST', headers: { origin }, body: JSON.stringify({userId: alice, paid: true}),
    },
  );
  const handler = userId => downloadLinkResponse(delivery, {
    publicOrigin: 'https://tapli.example',
    authenticate: async () => userId,
  });
  assert.equal((await handler(alice)(request('https://elsewhere.example'), itemId)).status, 403);
  assert.equal((await handler(null)(request(), itemId)).status, 401);
  assert.equal((await handler(bob)(request(), itemId)).status, 404, 'Ignore forged body owner and paid flag');
  assert.equal((await handler(alice)(request(), unpaid.itemId)).status, 404);
  const successfulResponse = await handler(alice)(request(), itemId);
  assert.equal(successfulResponse.status, 201);
  assert.match(successfulResponse.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await delivery.authorizePackage(ticketFrom((await successfulResponse.json()).downloadUrl)), {artifactId: build});
  console.log('PASS: paid and first-free links, per-item binding, ownership, scope, refund and expiry.');

  await query(`insert into private_delivery.access_events(session_id,scope,method,outcome,http_status,range_start,range_end,bytes_sent)
    values ($1,'download','HEAD','allowed',206,0,999,0),($1,'download','GET','allowed',206,0,999,1000)`, [granted[0]]);
  await rejected(`insert into private_delivery.access_events(scope,method,outcome,http_status,range_start,range_end)
    values ('download','GET','allowed',206,100,1)`, [], /check constraint/);
  for (const table of ['artifacts', 'entitlement_artifacts', 'install_sessions', 'access_events']) {
    await rejected(`delete from private_delivery.${table}`, [], /permission denied/);
  }

  await db.exec('reset role');
  const privateTables = await rows(`select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='private_delivery' and c.relkind='r'`);
  assert.equal(privateTables.length, 4);
  assert.ok(privateTables.every(table => table.relrowsecurity));
  assert.equal((await rows(`select * from pg_policies where schemaname='private_delivery'`)).length, 0);
  assert.equal((await rows(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private_delivery' and p.prosecdef`)).length, 0, 'No SECURITY DEFINER functions');
  const columns = (await rows(`select column_name from information_schema.columns where table_schema='private_delivery'`)).map(row => row.column_name);
  assert.ok(!columns.some(name => /^(token|manifest_token|download_token|secret|url|ip|user_agent|headers|payload|metadata)$/.test(name)), 'No raw secret/request storage');
  assert.ok(columns.includes('manifest_token_hash') && columns.includes('download_token_hash'));

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    for (const table of ['artifacts', 'entitlement_artifacts', 'install_sessions', 'access_events']) {
      await rejected(`select * from private_delivery.${table}`, [], /permission denied/);
      await rejected(`insert into private_delivery.${table} default values`, [], /permission denied/);
    }
    await rejected('select * from private_delivery.authorized_session($1,$2,$3)', [granted[0], 'manifest', granted[5]], /permission denied/);
    await rejected('select * from private_delivery.current_entitlement($1,$2,$3)', [alice, itemId, build], /permission denied/);
    await db.exec('reset role');
    for (const func of ['current_entitlement(uuid,uuid,uuid)', 'authorized_session(uuid,text,text)',
      'protect_artifact_identity()', 'validate_artifact_binding()', 'validate_install_session()']) {
      assert.equal((await rows('select has_function_privilege($1,$2,$3) as allowed', [role, `private_delivery.${func}`, 'EXECUTE']))[0].allowed, false);
    }
  }
  console.log('Private delivery SQL smoke passed: isolated base+extension, server-only access, paid/trial rights, binding, TTL, revocation and retries.');
} finally {
  await db.close();
}
