# Large IPA delivery — staged rollout

Current working owner pilot verifies a complete IPA in memory, capped at 64 MiB.
This succeeded for RUTUBE 46.6 on 2026-12-09 (owner reports application launches
and works). This result is not proof of installation on every device or account.
No production entitlement or signature-verification flag has changed.

## Constraints

- Inventory: 44 files; 41 above the current 64 MiB cap; largest 989859341 bytes.
- Supabase Edge Functions hosted limits: 256 MB memory, free-plan worker
  lifetime 150 seconds, CPU 2 seconds.
  https://supabase.com/docs/guides/functions/limits
- Supabase free bandwidth: 5 GB uncached plus 5 GB cached. Serving the entire
  catalog once exceeds the uncached allowance.
  https://supabase.com/docs/guides/storage/serving/bandwidth
- Render free web service is a test host, not production capacity. Local storage
  is ephemeral and egress has a monthly limit; overages may be billed.
  https://render.com/docs/free
  https://render.com/docs/outbound-bandwidth

## Proposed next implementation

Keep Drive as private source of truth. Do not expose a public Drive URL or
service-account key. Use a separate, disabled-by-default large-file pilot on
the Node host. Authorize a specific owner and pinned artifact, reserve
available monthly transfer budget before serving, then fetch the exact
retained revision using server-only credentials. Spool bounded bytes to a
private temporary file, verify exact byte count and full SHA-256, recheck
authorization, and only then stream the verified file. Use a one-file
concurrency limit and disk-space checks. Return exact Content-Length and
validated single ranges; close and remove temporary data on expiry, cancellation
and failure. Never serve from an unverified partial spool. The manifest still
uses short-lived scoped tokens. No signing or device eligibility changes.

Before enabling:
1. Confirm available disk, runtime limits, monthly bandwidth and a hard cost
   ceiling (no paid upgrade or unapproved overage).
2. Test oversized, short, corrupt and headerless responses; expired/revoked
   grants; range handling; cleanup; concurrent requests; and restarts.
3. Test one authorized larger IPA on a device with compatible distribution
   eligibility. Record installation and launch separately.
4. Only then consider staged expansion; customer delivery stays disabled until
   artifact-specific authorization and eligibility are established.

The large-file path described here is a design, not an implemented or tested
production feature. Do not remove the existing memory cap to enable the catalog.
