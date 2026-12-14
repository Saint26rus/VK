// Isolated database fixtures: no real files, signatures or distribution rights.
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const db = new PGlite();
const q = (sql, args = []) => db.query(sql, args);
const rows = async (sql, args = []) => (await q(sql, args)).rows;
const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const app = '33333333-3333-4333-8333-333333333333';
const other = '44444444-4444-4444-8444-444444444444';
const guide = '55555555-5555-4555-8555-555555555555';
const artifact = '66666666-6666-4666-8666-666666666666';
const sha = 'a'.repeat(64), key = 'builds/' + sha + '.ipa';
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
  for (const file of ['schema.sql','private-delivery.sql','trial-delivery.sql','trial-drive.sql','ota-installer.sql'])
    await db.exec(await readFile(new URL('../' + file, import.meta.url), 'utf8'));
  await q('insert into auth.users values ($1),($2)', [alice,bob]);
  await q('insert into public.profiles(user_id) values ($1),($2)', [alice,bob]);
  await q(`insert into public.apps(id,slug,name,category,icon_key,price_minor,is_published)
    values ($1,'fixture','Fixture','other','fixture',100,true)`, [app]);
  await q(`insert into public.installation_guides(id,app_id,version,title,method_name,steps,access_minutes,published_at)
    values ($1,$2,1,'Fixture guide','Fixture method','[{"title":"Test"}]',60,now())`, [guide,app]);
  await q(`update public.apps set active_guide_id=$2,is_demo=false,is_available=true,trial_eligible=true,
    installation_verified_at=now() where id=$1`, [app,guide]);
  await q(`insert into private_delivery.artifacts(id,app_id,bundle_identifier,short_version,bundle_version,
    storage_provider,storage_bucket,object_key,object_version,content_sha256,byte_size,status,
    signature_verified_at,installation_verified_at,signing_valid_until)
    values ($1,$2,'com.example.fixture','1','1','supabase','fixture-private',$3,'version-1',$4,100,'ready',
    now()-interval '1 minute',now()-interval '1 minute',now()+interval '1 hour')`, [artifact,app,key,sha]);
  await q("insert into storage.buckets values ('fixture-private',false)");
  await q("insert into storage.objects values ('fixture-private',$1,'version-1','{\"size\":100}')",[key]);
  const catalog = user => rows('select * from public.tapli_trial_catalog($1)',[user]);
  const claim = (user,selected=app) => rows("select public.tapli_claim_trial($1,$2,'trial-pilot-v1') as item",[user,selected]);
  const file = (user,item) => rows('select * from public.tapli_trial_file($1,$2)',[user,item]);
  await db.exec('set role service_role');
  assert.equal((await catalog(alice)).length,0);
  await assert.rejects(() => claim(alice), /TRIAL_UNAVAILABLE/);
  await db.exec('reset role');
  await q('update private_delivery.trial_settings set enabled=true');
  await db.exec('set role service_role');
  assert.equal((await catalog(alice)).length,0,'No rights approval');
  await assert.rejects(() => claim(alice), /TRIAL_UNAVAILABLE/);
  await db.exec('reset role');
  await q("insert into private_delivery.distribution_approvals(artifact_id,rights_reference,valid_until) values ($1,'fixture-only',now()+interval '1 hour')",[artifact]);
  await db.exec('set role service_role');
  assert.equal((await catalog(alice)).length,1);
  const item=(await claim(alice))[0].item;
  assert.equal((await claim(alice))[0].item,item,'Idempotent retry');
  await assert.rejects(() => claim(alice,other), /TRIAL_ALREADY_CLAIMED/);
  assert.equal((await catalog(alice)).length,0);
  assert.equal((await file(alice,item)).length,1);
  assert.equal((await file(bob,item)).length,0,'Foreign item denied');
  assert.equal(Number((await rows('select count(*) as n from public.orders'))[0].n),1);
  assert.equal(Number((await rows('select count(*) as n from public.payments'))[0].n),0);
  await db.exec('reset role');
  await q("update storage.objects set version='version-2'");
  await db.exec('set role service_role');
  assert.equal((await file(alice,item)).length,0,'Changed object denied');
  await db.exec('reset role');
  await q("update storage.objects set version='version-1'");
  await q('update private_delivery.distribution_approvals set revoked_at=now()');
  await db.exec('set role service_role');
  assert.equal((await file(alice,item)).length,0,'Revoked rights denied');
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await assert.rejects(() => catalog(alice),/permission denied/);
  console.log('PASS: closed gate, approval, one claim, idempotency, ownership, file version and revocation');
  await db.exec('reset role');
  // Simulated Drive metadata only; this never reads or publishes real files.
  const driveArtifact = '77777777-7777-4777-8777-777777777777';
  const folderId = 'fixture-folder-123', fileId = 'fixture-file-123', revisionId = 'revision-1';
  await q(`insert into private_delivery.artifacts(id,app_id,bundle_identifier,short_version,bundle_version,
    storage_provider,storage_bucket,object_key,object_version,content_sha256,byte_size,status,
    signature_verified_at,installation_verified_at,signing_valid_until)
    values ($1,$2,'com.example.fixture','1','1','google_drive',$3,$4,$5,$6,100,'ready',
    now()-interval '1 minute',now()-interval '1 minute',now()+interval '1 hour')`,
    [driveArtifact,app,folderId,fileId,revisionId,sha]);
  const driveCatalog = user => rows('select * from public.tapli_drive_candidates($1)',[user]);
  const driveClaim = (user,selected=app,build=driveArtifact) =>
    rows("select public.tapli_claim_drive_trial($1,$2,'trial-pilot-v1',$3) as item",[user,selected,build]);
  const driveFile = (user,item) => rows('select * from public.tapli_drive_file($1,$2)',[user,item]);
  await db.exec('set role service_role');
  assert.equal((await driveCatalog(bob)).length,0,'Drive rights approval required');
  await assert.rejects(() => driveClaim(bob), /TRIAL_UNAVAILABLE/);
  await db.exec('reset role');
  await q("insert into private_delivery.distribution_approvals(artifact_id,rights_reference,valid_until) values ($1,'fixture-only',now()+interval '1 hour')",[driveArtifact]);
  await db.exec('set role service_role');
  const source = (await driveCatalog(bob))[0];
  assert.equal(source.file_id,fileId);
  assert.equal(source.revision_id,revisionId);
  assert.equal((await driveCatalog(alice)).length,0,'Existing trial cannot get a new Drive trial');
  await assert.rejects(() => driveClaim(bob,app,artifact), /TRIAL_UNAVAILABLE/);
  const driveItem = (await driveClaim(bob))[0].item;
  assert.equal((await driveClaim(bob))[0].item,driveItem);
  await assert.rejects(() => driveClaim(bob,other), /TRIAL_ALREADY_CLAIMED/);
  assert.equal((await driveFile(alice,driveItem)).length,0);
  assert.equal((await driveFile(bob,driveItem))[0].file_id,fileId);
  await db.exec('reset role');
  await db.exec('set role service_role');
  const mh = 'b'.repeat(64), dh = 'c'.repeat(64);
  const create = (user, m=mh, d=dh) => rows('select * from public.tapli_ota_create($1,$2,$3,$4)',[user,driveItem,m,d]);
  const resolve = (scope, hash) => rows('select * from public.tapli_ota_resolve($1,$2)',[scope,hash]);
  assert.equal((await create(alice)).length,0,'Foreign order denied');
  assert.equal((await create(bob)).length,1);
  assert.equal((await resolve('manifest',mh))[0].bundle_identifier,'com.example.fixture');
  assert.equal((await resolve('download',dh))[0].file_id,fileId);
  assert.equal((await resolve('download',mh)).length,0,'Scope separation');
  assert.equal((await resolve('manifest',dh)).length,0);
  assert.equal((await create(bob,'d'.repeat(64),'e'.repeat(64))).length,1);
  assert.equal((await resolve('manifest',mh)).length,0,'Replaced session revoked');
  await db.exec('reset role');
  await q("update private_delivery.distribution_approvals set revoked_at=now() where artifact_id=$1",[driveArtifact]);
  await db.exec('set role service_role');
  assert.equal((await resolve('download','e'.repeat(64))).length,0,'Fresh approval required');
  assert.equal((await create(bob)).length,0,'Revoked approval denies creation');
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await assert.rejects(() => resolve('manifest','d'.repeat(64)),/permission denied/);
  await assert.rejects(() => create(bob),/permission denied/);
  await db.exec('reset role');
  console.log('PASS: OTA ownership, separated tickets, replacement, revoked approval and grants');
  await db.exec('set role service_role');
  assert.equal((await driveFile(bob,driveItem)).length,0,'Drive rights revoked');
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await assert.rejects(() => driveCatalog(bob),/permission denied/);
  console.log('PASS: Drive approval, pinned artifact, ownership, idempotency and revocation');
} finally { await db.close(); }
