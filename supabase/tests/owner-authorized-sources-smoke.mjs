// Isolated synthetic file identities and owner statements; no live credentials,
// IPA, provider requests, production approvals or signing assertions.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const db = new PGlite();
const q = (sql, args = []) => db.query(sql, args);
const rows = async (sql, args = []) => (await q(sql, args)).rows;
const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const rutube = "33333333-3333-4333-8333-333333333333";
const binary = "44444444-4444-4444-8444-444444444444";
const metadata = "55555555-5555-4555-8555-555555555555";
const folder = "folder-fixture-001";
const file = (app) => `file-${app}`;
const sha = (app) => app === rutube ? "a".repeat(64) : app === binary ? "b".repeat(64) : "c".repeat(64);
const bundle = (app) => app === rutube ? "com.example.rutube" : app === binary ? "com.example.binary" : "com.example.metadata";
const source = (owner, slug) => rows("select * from public.tapli_owner_ota_app_source($1,$2)", [owner, slug]);
const create = (owner, slug, manifest, download) => rows("select * from public.tapli_owner_ota_app_create($1,$2,$3,$4)", [owner, slug, manifest, download]);
const resolve = (scope, hash) => rows("select * from public.tapli_owner_ota_app_resolve($1,$2)", [scope, hash]);
async function asRole(role, action) {
  assert.ok(["service_role", "anon", "authenticated"].includes(role));
  await db.exec(`set role ${role}`);
  try { return await action(); } finally { await db.exec("reset role"); }
}
const service = (action) => asRole("service_role", action);
async function rollback(action) {
  await db.exec("begin");
  try { await action(); } finally { await db.exec("rollback"); }
}

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema private_delivery;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
    create table public.profiles(user_id uuid primary key references auth.users(id));
    create table public.apps(id uuid primary key,slug text unique,name text,is_available boolean);
    create table private_delivery.drive_inventory(app_id uuid primary key references public.apps(id),folder_id text,file_id text,listed_byte_size bigint,catalog_bundle_identifier text,catalog_bundle_version text);
    create table private_delivery.drive_audit(app_id uuid,content_sha256 text,byte_size bigint,bundle_identifier text,bundle_version text,cms_signature_matches_code_directory boolean,primary key(app_id,content_sha256));
    create table private_delivery.owner_install_review_reports(owner_user_id uuid,app_id uuid,catalog_file_id text,catalog_byte_size bigint,catalog_bundle_identifier text,catalog_bundle_version text,reported_result text,provenance text,recorded_at timestamptz default now());
    create table private_delivery.ipa_metadata_review_reports(app_id uuid,file_id text,content_sha256 text,byte_size bigint,bundle_identifier text,bundle_version text,report_metadata_matches boolean,recorded_at timestamptz default now());
    create table private_delivery.artifacts(id uuid);
    create table private_delivery.distribution_approvals(id uuid);
    create table private_delivery.approved_drive_files(app_id uuid,folder_id text,file_id text,revision_id text,byte_size bigint,content_sha256 text);
    grant usage on schema private_delivery,public to service_role;
    grant usage on schema private_delivery to anon,authenticated;
  `);
  await db.exec(await readFile(new URL("../owner-ota-pilot.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../owner-ota-per-app.sql", import.meta.url), "utf8"));
  await q("insert into auth.users values ($1,now(),false,null),($2,now(),false,null)", [alice, bob]);
  await q("insert into public.profiles values ($1),($2)", [alice, bob]);
  for (const [app, slug] of [[rutube, "rutube"], [binary, "fixture-binary"], [metadata, "fixture-metadata"]]) {
    await q("insert into public.apps values ($1,$2,$2,false)", [app, slug]);
    await q("insert into private_delivery.drive_inventory values ($1,$2,$3,900000000,$4,'1')", [app, folder, file(app), bundle(app)]);
  }
  // The actual migration is exercised against an already functional legacy grant.
  await q("insert into private_delivery.drive_audit values ($1,$2,900000000,$3,'1',true)", [rutube, sha(rutube), bundle(rutube)]);
  await q("insert into private_delivery.owner_ota_grants(user_id,app_id,folder_id,file_id,revision_id,byte_size,content_sha256,expires_at) values ($1,$2,$3,$4,'revision-1',900000000,$5,now()+interval '1 hour')", [alice, rutube, folder, file(rutube), sha(rutube)]);
  const legacyBefore = await rows("select * from private_delivery.owner_ota_sources");
  const legacyGrantBefore = await rows("select * from private_delivery.owner_ota_grants");
  await service(async () => {
    assert.equal((await rows("select * from public.tapli_owner_ota_create($1,$2,$3)", [alice, "1".repeat(64), "2".repeat(64)])).length, 1);
  });
  const legacySessionsBefore = await rows("select * from private_delivery.owner_ota_sessions");
  await db.exec(await readFile(new URL("../owner-ota-authorized-sources.sql", import.meta.url), "utf8"));
  assert.deepEqual(await rows("select * from private_delivery.owner_ota_sources"), legacyBefore);
  assert.deepEqual(await rows("select * from private_delivery.owner_ota_sessions"), legacySessionsBefore);
  const legacyAfter = (await rows("select * from private_delivery.owner_ota_grants"))[0];
  const { owner_authorized_at, owner_authorization_reference, ...legacyIdentity } = legacyAfter;
  assert.equal(owner_authorized_at, null);
  assert.equal(owner_authorization_reference, null);
  assert.deepEqual(legacyIdentity, legacyGrantBefore[0]);
  assert.equal((await rows("select * from private_delivery.owner_ota_grants")).length, 1);
  const legacySnapshot = (await rows("select * from private_delivery.owner_ota_source_snapshots"))[0];
  assert.equal(legacySnapshot.evidence_kind, "legacy_grant");
  assert.equal(legacySnapshot.provider_checked_at, null);
  await service(async () => {
    assert.equal((await resolve("manifest", "1".repeat(64)))[0].slug, "rutube");
    assert.equal((await resolve("download", "2".repeat(64)))[0].slug, "rutube");
  });

  async function snapshot(app, kind, checked = true) {
    await q(`insert into private_delivery.owner_ota_source_snapshots
      (app_id,content_sha256,folder_id,file_id,revision_id,byte_size,bundle_identifier,bundle_version,provider_checked_at,evidence_kind)
      values ($1,$2,$3,$4,'revision-1',900000000,$5,'1',case when $6 then now() else null end,$7)`,
      [app, sha(app), folder, file(app), bundle(app), checked, kind]);
  }
  async function grant(app, authorized = true) {
    await q(`insert into private_delivery.owner_ota_grants
      (user_id,app_id,folder_id,file_id,revision_id,byte_size,content_sha256,expires_at,owner_authorized_at,owner_authorization_reference)
      values ($1,$2,$3,$4,'revision-1',900000000,$5,now()+interval '1 hour',case when $6 then now() else null end,case when $6 then 'synthetic-owner-instruction' else null end)`,
      [alice, app, folder, file(app), sha(app), authorized]);
  }
  async function report(app) {
    await q("insert into private_delivery.owner_install_review_reports(owner_user_id,app_id,catalog_file_id,catalog_byte_size,catalog_bundle_identifier,catalog_bundle_version,reported_result,provenance) values ($1,$2,$3,900000000,$4,'1','passed','owner_self_report')", [alice, app, file(app), bundle(app)]);
  }
  await snapshot(binary, "binary_audit", false);
  await grant(binary, false);
  // A real archive observation is sufficient for identity; personal delivery
  // does not turn its CMS flag into a production-signature certification.
  await q("insert into private_delivery.drive_audit values ($1,$2,900000000,$3,'1',false)", [binary, sha(binary), bundle(binary)]);
  await report(binary);
  await service(async () => assert.equal((await source(alice, "fixture-binary")).length, 0));
  await q("update private_delivery.owner_ota_source_snapshots set provider_checked_at=now() where app_id=$1", [binary]);
  await service(async () => assert.equal((await source(alice, "fixture-binary")).length, 0, "Provider check alone grants nothing"));
  await q("update private_delivery.owner_ota_grants set owner_authorized_at=now(),owner_authorization_reference='synthetic-owner-instruction' where app_id=$1", [binary]);
  await service(async () => {
    assert.equal((await source(alice, "fixture-binary")).length, 1);
    assert.equal((await source(bob, "fixture-binary")).length, 0);
    assert.equal((await source(alice, "unrelated")).length, 0);
    assert.equal((await create(bob, "fixture-binary", "3".repeat(64), "4".repeat(64))).length, 0);
    assert.equal((await create(alice, "fixture-binary", "3".repeat(64), "3".repeat(64))).length, 0);
    assert.equal((await create(alice, "fixture-binary", "bad", "4".repeat(64))).length, 0);
    assert.equal((await create(alice, "fixture-binary", "3".repeat(64), "4".repeat(64))).length, 1);
    assert.equal((await resolve("manifest", "3".repeat(64)))[0].file_id, file(binary));
    assert.equal((await resolve("download", "4".repeat(64)))[0].file_id, file(binary));
    assert.equal((await resolve("download", "3".repeat(64))).length, 0);
  });

  // This file has metadata evidence only. Its grant must work without creating
  // a fake drive_audit row, signature approval or production artifact.
  await snapshot(metadata, "metadata_report");
  await grant(metadata);
  await report(metadata);
  await service(async () => assert.equal((await source(alice, "fixture-metadata")).length, 0));
  await q("insert into private_delivery.ipa_metadata_review_reports(app_id,file_id,content_sha256,byte_size,bundle_identifier,bundle_version,report_metadata_matches) values ($1,$2,$3,900000000,$4,'1',true)", [metadata, file(metadata), sha(metadata), bundle(metadata)]);
  await service(async () => {
    assert.equal((await source(alice, "fixture-metadata")).length, 1);
    assert.equal((await create(alice, "fixture-metadata", "5".repeat(64), "6".repeat(64))).length, 1);
  });
  assert.equal((await rows("select * from private_delivery.drive_audit where app_id=$1", [metadata])).length, 0);

  for (const sql of [
    "update private_delivery.owner_ota_source_snapshots set provider_checked_at=null where app_id=$1",
    "update private_delivery.owner_ota_source_snapshots set provider_checked_at=now()+interval '1 hour' where app_id=$1",
    "update private_delivery.owner_ota_source_snapshots set evidence_kind='binary_audit' where app_id=$1",
    "update private_delivery.ipa_metadata_review_reports set report_metadata_matches=false where app_id=$1",
    "update private_delivery.ipa_metadata_review_reports set bundle_version='wrong' where app_id=$1",
    "update private_delivery.ipa_metadata_review_reports set file_id='other-file-0001' where app_id=$1",
    "update private_delivery.ipa_metadata_review_reports set content_sha256=repeat('d',64) where app_id=$1",
    "update private_delivery.owner_install_review_reports set reported_result='failed' where app_id=$1",
    "update private_delivery.owner_install_review_reports set owner_user_id='22222222-2222-4222-8222-222222222222' where app_id=$1",
    "update private_delivery.owner_install_review_reports set catalog_byte_size=1 where app_id=$1",
    "update private_delivery.owner_install_review_reports set catalog_bundle_identifier='com.example.other' where app_id=$1",
    "update private_delivery.drive_inventory set file_id='other-file-0001' where app_id=$1",
    "update private_delivery.drive_inventory set catalog_bundle_version='wrong' where app_id=$1",
    "update private_delivery.owner_ota_grants set owner_authorized_at=null,owner_authorization_reference=null where app_id=$1",
    "update private_delivery.owner_ota_grants set owner_authorized_at=now()+interval '1 hour' where app_id=$1",
    "update private_delivery.owner_ota_grants set expires_at=now()-interval '1 second' where app_id=$1",
    "update public.apps set is_available=true where id=$1",
  ]) {
    await rollback(async () => {
      await q(sql, [metadata]);
      await service(async () => {
        assert.equal((await source(alice, "fixture-metadata")).length, 0, sql);
        assert.equal((await resolve("download", "6".repeat(64))).length, 0, sql);
      });
    });
  }
  await rollback(async () => {
    await q("update auth.users set banned_until=now()+interval '1 hour' where id=$1", [alice]);
    await service(async () => assert.equal((await source(alice, "fixture-metadata")).length, 0));
  });
  await rollback(async () => {
    await q("update private_delivery.owner_ota_sessions set revoked=true where manifest_hash=$1", ["5".repeat(64)]);
    await service(async () => assert.equal((await resolve("download", "6".repeat(64))).length, 0));
  });
  await rollback(async () => {
    await q("update private_delivery.owner_ota_sessions set created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' where manifest_hash=$1", ["5".repeat(64)]);
    await service(async () => assert.equal((await resolve("download", "6".repeat(64))).length, 0));
  });

  for (const [column, expression] of [
    ["app_id", `'${binary}'::uuid`], ["content_sha256", "repeat('d',64)"],
    ["folder_id", "'other-folder-001'"], ["file_id", "'other-file-0001'"],
    ["revision_id", "'other-revision'"], ["byte_size", "1"],
    ["bundle_identifier", "'com.example.other'"], ["bundle_version", "'2'"],
    ["created_at", "created_at+interval '1 second'"],
  ]) {
    await assert.rejects(() => q(`update private_delivery.owner_ota_source_snapshots set ${column}=${expression} where app_id=$1`, [metadata]), /OWNER_SOURCE_IDENTITY_IMMUTABLE/);
  }
  for (const [column, expression] of [
    ["id", "gen_random_uuid()"], ["user_id", `'${bob}'::uuid`],
    ["app_id", `'${binary}'::uuid`], ["content_sha256", "repeat('d',64)"],
    ["folder_id", "'other-folder-001'"], ["file_id", "'other-file-0001'"],
    ["revision_id", "'other-revision'"], ["byte_size", "1"],
  ]) {
    await assert.rejects(() => q(`update private_delivery.owner_ota_grants set ${column}=${expression} where app_id=$1`, [metadata]), /OWNER_GRANT_IDENTITY_IMMUTABLE/);
  }
  await service(async () => {
    assert.equal((await resolve("download", "6".repeat(64)))[0].file_id, file(metadata));
    assert.equal((await create(alice, "fixture-binary", "7".repeat(64), "8".repeat(64))).length, 1);
    assert.equal((await resolve("download", "4".repeat(64))).length, 0, "Replacement revokes the prior session");
    assert.equal((await resolve("download", "8".repeat(64)))[0].file_id, file(binary));
    assert.equal((await resolve("download", "6".repeat(64)))[0].file_id, file(metadata));
  });

  for (const role of ["anon", "authenticated"]) {
    await asRole(role, async () => {
      await assert.rejects(() => source(alice, "fixture-metadata"), /permission denied/);
      await assert.rejects(() => rows("select * from private_delivery.owner_ota_source_snapshots"), /permission denied/);
      await assert.rejects(() => rows("select * from private_delivery.owner_ota_app_sources"), /permission denied/);
    });
  }
  await service(async () => {
    assert.equal((await rows("select * from private_delivery.owner_ota_source_snapshots")).length, 3);
    await assert.rejects(() => q("update private_delivery.owner_ota_source_snapshots set provider_checked_at=now()"), /permission denied/);
    await assert.rejects(() => q("delete from private_delivery.owner_ota_source_snapshots"), /permission denied/);
    await assert.rejects(() => q("update private_delivery.owner_ota_grants set expires_at=now()"), /permission denied/);
  });
  assert.equal((await rows("select * from private_delivery.approved_drive_files")).length, 0);
  assert.equal((await rows("select * from private_delivery.artifacts")).length, 0);
  assert.equal((await rows("select * from private_delivery.distribution_approvals")).length, 0);
  console.log("PASS: owner authorization, provider identity, real evidence, legacy preservation, immutable grants, scoped/revoked/expired sessions and private privileges");
} finally {
  await db.close();
}
