# Tapli — Google Drive pilot

Drive is the primary binary source for new free-app claims. The Supabase bucket
remains private and unused. No file is moved, copied, published or granted a
distribution approval automatically.

## One-time owner setup (no paid services)

1. In Google Cloud Console create a dedicated project, enable Google Drive API,
   and create a service account without project IAM roles. Stay on Standard
   Tier; do not attach billing or enable paid quota increases.
2. Share only the dedicated approved-builds folder with the service account as
   Viewer. Keep general access Restricted. Do not share the parent archive.
3. Create a JSON credential for that service account and configure the following
   Edge Function secrets directly in the Tapli Supabase dashboard:
   TAPLI_DRIVE_FOLDER_ID (approved folder ID), TAPLI_DRIVE_CLIENT_EMAIL
   (client_email from JSON), TAPLI_DRIVE_PRIVATE_KEY (private_key from JSON).
   Never paste credentials into chat, GitHub or browser code. Revoke unused keys.
4. Only put a build in that folder once distribution permission and the allowed
   installation method are confirmed. Keep the specific binary revision forever
   using Drive Manage versions. Record the verified SHA-256, size, revision ID,
   folder/file IDs and signing validity in private_delivery.artifacts using
   provider google_drive. Record genuine rights evidence in distribution_approvals.
   Never overwrite an approved file; upload a new file for each new build.
5. The gateway checks the current folder, exact head revision, retained revision,
   SHA-256 and size, then probes the pinned revision before committing a claim.
   Every download rechecks ownership, rights, expiry and metadata, and reads only
   the retained revision via Drive API. No Google IDs or credentials are returned
   to the buyer. Missing configuration or a changed revision fails closed.
6. Verify real authenticated download including HEAD and Range, free hosting
   timeout/egress and Google API quotas. Test an authorized small file first.
   Do not assume large transfers complete on free Edge/Render. The current
   browser route does not implement automatic iOS installation.
7. Only then enable database trial_settings and TAPLI_TRIAL_ENABLED in Render.
   Rollback: disable both switches; no trial claims are erased.

Existing Supabase pilot RPCs are retained for rollback and fixture testing; they
are server-only. All new public gateway actions use Drive. The gateway performs
its own remote Supabase Auth verification, not an unverified JWT decode.
