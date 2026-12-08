# Tapli first-app delivery pilot

The server-controlled trial gate is disabled by default in both Render and Supabase.
No real packages, rights approvals or catalog entries are provisioned by this change.

- The Edge Function uses the project's built-in service credential internally.
  Every request first verifies the buyer's JWT with Supabase Auth and requires
  a confirmed email and a non-anonymous account. The caller cannot supply a user ID.
- The service-only SQL transaction checks the eligible app and exact private object,
  records one trial, and binds its order item to that artifact atomically. An
  idempotent retry returns the original item; a second app cannot consume another trial.
- A download goes through the account cookie, gateway and database on each GET/HEAD
  or single Range request. No public object URL, service key or signing token is
  returned. The private file must match the pinned storage version and size.
  Do not overwrite storage objects; upload a new hash-addressed key instead.
- This is a browser IPA download, not an iOS installation or Apple signing system.
  The existing separate manifest/session module is not wired to the live site here.

## Activation prerequisites

1. Confirm written distribution permission and permitted Apple installation method
   for the exact build. A successful personal installation alone is not permission.
2. Upload the authorized, verified artifact through the Storage API to a private
   bucket, record its immutable version, SHA-256, size and signing validity.
   No browser role should have write access. Verify object contents and installation.
3. Create the catalog entry, reviewed guide and rights approval. Provide actual
   reviewed pilot terms and a matching terms version. Test with an authorized file.
4. Enable the database gate and TAPLI_TRIAL_ENABLED on Render only after review,
   test one successful browser download and deny foreign, revoked and expired
   requests. Verify HEAD/Range and hosting limits with real files. Keep payment off.
5. Rollback: disable the database gate and Render flag. Existing trial claims remain
   intact; no second allowance is automatically restored.

The SQL fixture tests use simulated storage metadata in an isolated PGlite DB.
The production database contains no approved artifacts; no user entitlement has
been consumed. Public distribution is not authorized by this change.
