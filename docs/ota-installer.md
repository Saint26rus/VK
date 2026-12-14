# OTA installer: controlled rollout

For authorized Apple distribution only, using an appropriately signed IPA
and devices eligible for that provisioning profile. This is not a signing
service, public enterprise distribution mechanism or device authorization bypass.

The browser first requests a session for an existing order item. The server
verifies the authenticated buyer, rechecks the approved pinned Drive revision,
and issues separate bearer tickets for the manifest and package. Tickets are
stored as hashes; sessions expire within 15 minutes and are rechecked on every
asset request. A ticket is transferable until expiry, not a device binding.
Never log tickets, URLs containing them, or credentials. Verify hosting
access-log behavior before enabling production. No Apple ID credentials needed.

Rollout remains disabled. Apply ota-installer.sql only after isolated database
tests pass. Deploy the tapli-install Edge Function with verify_jwt=false only
because it authenticates creation remotely and verifies scoped tickets for all
asset requests. Generate a fresh random 32-byte HMAC secret as hex and store
TAPLI_INSTALL_HMAC_KEY in Supabase Secrets, never in the repo or browser.
Keep TAPLI_OTA_ENABLED false on both hosts until a specific approved build
is registered, its signing and device eligibility are verified, and actual
large-file streaming and Safari installation are tested on an eligible iPhone.
Do not enable billing. Existing trial gate and distribution approval are
independently required. The installer does not claim a free entitlement.

Apple documentation: https://support.apple.com/guide/deployment/depce7cefc4d/web
