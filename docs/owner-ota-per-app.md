# Per-app owner installation
Draft integration, not applied to production. New per-app RPCs preserve the
legacy RUTUBE scope. Other apps require their own owner grant and the matching
approved immutable artifact, audit and valid distribution approval. Revocation
or expiry prevents session resolution. No app is granted access by this migration.
The existing RUTUBE full-body hash path is unchanged. For approved non-RUTUBE
artifacts the separately tested streaming path validates HTTP framing and byte
counts after the Drive metadata and pinned revision checks.
Deploy only after isolated SQL, browser and authorized provider/device tests,
with SQL installed before the Edge Function and frontend. Do not copy fixture
approvals or assume a signature from a SHA-256 match. No production data changes
in this PR.
